/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Copy,
  ExternalLink,
  FileImage,
  FileSpreadsheet,
  FileText,
  FolderPlus,
  HelpCircle,
  Layers,
  Loader2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import {
  addQuestionsREST,
  createFormREST,
  createSpreadsheetREST,
  FormQuestionRESTInput,
  getFolderContents,
  moveFileToFolder,
  verifyCreatedFormREST,
} from '../lib/googleApi';
import { copyTextSafely } from '../lib/clipboard';
import {
  computeSmartPointDistribution,
  SmartScoreResult,
  SmartScoreStrategy,
} from '../lib/smartQuizScoring';
import {
  detectDocumentFormat,
  extractRichDocx,
  fileToBase64,
  MAX_UPLOAD_SIZE_BYTES,
} from '../lib/docxExtractor';
import {
  applyAnswerKeysAndValidate,
  buildQuizDocumentFromAiResult,
  getCorrectAnswerLabels,
  parseStructuredQuizText,
  validateQuizDocument,
} from '../lib/quizDocumentParser';
import {
  CreatedFormSummary,
  DEFAULT_PIPELINE_STEPS,
  ParsedQuizDocument,
  ParsedQuizQuestion,
  PipelineStepState,
  QuizFormCreationConfig,
  QuizGroup,
} from '../lib/quizTypes';
import QuizQuestionEditorCard from './QuizQuestionEditorCard';

const DRAFT_STORAGE_KEY = 'medform_quiz_draft_v2';
const OPTION_LABELS = 'ABCDEFGHIJKL'.split('');

interface WordToFormCreatorProps {
  token: string;
  folderId: string;
  folderName: string;
  globalAppsScriptUrl: string;
  onSuccess: () => void;
}

type WorkflowStage = 1 | 2 | 3 | 4 | 5 | 6;
type QuestionFilter = 'all' | 'warnings' | 'needs_review' | 'missing' | 'excluded';
type ParserEngineChoice = 'ai' | 'structured_local';

interface SavedDraftPayload {
  savedAt: string;
  doc: ParsedQuizDocument;
  config: QuizFormCreationConfig;
  stage: WorkflowStage;
}

/**
 * Compatibility export for any external caller expecting parseTextToQuestions.
 */
export function parseTextToQuestions(rawText: string) {
  const doc = parseStructuredQuizText(rawText, {
    sourceFormat: 'text',
    extractionEngine: 'structured_docx_local',
  });
  return {
    title: doc.title,
    description: doc.description,
    questions: doc.questions.map((q) => ({
      id: q.id,
      title: q.title,
      type: q.type,
      options: q.options.map((o) => o.text),
      required: q.required,
      points: q.points,
      correctAnswer: q.correctAnswer,
      correctAnswers: q.correctAnswers,
    })),
  };
}

function makeLocalId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function buildDefaultConfig(
  title: string,
  description: string,
  globalAppsScriptUrl: string
): QuizFormCreationConfig {
  return {
    formTitle: title || '',
    formDescription: description || '',
    isQuizMode: true,
    quizScoreMode: 'fixed',
    fixedPointsValue: 1,
    totalQuizPoints: 10,
    smartScoreStrategy: 'last',
    shuffleQuestions: false,
    shuffleOptions: false,
    requireAllQuestions: true,
    collectEmail: false,
    timeLimitNote: '',
    outputMode: 'single_with_sections',
    useAppsScript: Boolean(globalAppsScriptUrl),
    sheetConnectionMode: 'create_new',
    selectedSheetId: '',
  };
}

const STAGE_ITEMS: Array<{ id: WorkflowStage; short: string; label: string }> = [
  { id: 1, short: '1', label: 'Tải tài liệu' },
  { id: 2, short: '2', label: 'AI phân tích' },
  { id: 3, short: '3', label: 'Kiểm tra câu hỏi' },
  { id: 4, short: '4', label: 'Xác nhận đáp án' },
  { id: 5, short: '5', label: 'Thiết lập Form' },
  { id: 6, short: '6', label: 'Hoàn tất' },
];

export const WordToFormCreator: React.FC<WordToFormCreatorProps> = ({
  token,
  folderId,
  folderName,
  globalAppsScriptUrl,
  onSuccess,
}) => {
  const [stage, setStage] = useState<WorkflowStage>(1);
  const [sourceType, setSourceType] = useState<'upload' | 'paste'>('upload');
  const [parserChoice, setParserChoice] = useState<ParserEngineChoice>('ai');
  const [dragActive, setDragActive] = useState(false);
  const [inputText, setInputText] = useState('');

  // Pending retry context when AI fails so user can retry or explicitly switch parser
  const [lastSourceContext, setLastSourceContext] = useState<{
    fileName?: string;
    sourceFormat: ParsedQuizDocument['sourceFormat'];
    structuredText?: string;
    fileBase64?: string;
    mimeType?: string;
  } | null>(null);

  // Pipeline state (Stage 2)
  const [pipelineSteps, setPipelineSteps] = useState<PipelineStepState[]>(
    DEFAULT_PIPELINE_STEPS.map((s) => ({ ...s }))
  );
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [analysisLogNote, setAnalysisLogNote] = useState<string | null>(null);

  // Parsed document & form configuration (Stages 3–5)
  const [quizDoc, setQuizDoc] = useState<ParsedQuizDocument | null>(null);
  const [config, setConfig] = useState<QuizFormCreationConfig>(() =>
    buildDefaultConfig('', '', globalAppsScriptUrl)
  );
  const [answersConfirmed, setAnswersConfirmed] = useState(false);

  // Filters & view controls (Stage 3)
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGroupFilter, setSelectedGroupFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<QuestionFilter>('all');
  const [showDocWarnings, setShowDocWarnings] = useState(true);

  // Opt-in AI answer suggestions (Stage 4)
  const [isSuggestingAnswers, setIsSuggestingAnswers] = useState(false);
  const [suggestStatusMessage, setSuggestStatusMessage] = useState<string | null>(null);

  // Google Sheets list in active folder (Stage 5)
  const [folderSheets, setFolderSheets] = useState<Array<{ id: string; name: string }>>([]);
  const [isLoadingSheets, setIsLoadingSheets] = useState(false);

  // Form creation state & idempotency guard (Stage 5–6)
  const [isCreating, setIsCreating] = useState(false);
  const isCreatingRef = useRef(false);
  const [creationError, setCreationError] = useState<string | null>(null);
  const [creationProgressText, setCreationProgressText] = useState('');
  const [createdSummaries, setCreatedSummaries] = useState<CreatedFormSummary[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Draft recovery banner
  const [savedDraft, setSavedDraft] = useState<SavedDraftPayload | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  // Global notice message
  const [globalNotice, setGlobalNotice] = useState<{
    type: 'error' | 'warning' | 'info' | 'success';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Load saved draft indicator on mount
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(DRAFT_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as SavedDraftPayload;
      if (parsed?.doc && Array.isArray(parsed.doc.questions) && parsed.doc.questions.length > 0) {
        setSavedDraft(parsed);
      }
    } catch {
      // Ignore corrupt draft
    }
  }, []);

  // Auto-save working draft whenever document or config changes in stages 3–5
  useEffect(() => {
    if (!quizDoc || stage === 6 || stage === 1 || stage === 2) return;
    const timer = window.setTimeout(() => {
      try {
        const nowIso = new Date().toISOString();
        const payload: SavedDraftPayload = {
          savedAt: nowIso,
          doc: quizDoc,
          config,
          stage,
        };
        window.localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify(payload));
        setDraftSavedAt(nowIso);
      } catch {
        // Ignore quota errors in restricted browsers
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [quizDoc, config, stage]);

  // Sync default useAppsScript when globalAppsScriptUrl becomes available
  useEffect(() => {
    if (globalAppsScriptUrl && !quizDoc) {
      setConfig((prev) => ({ ...prev, useAppsScript: true }));
    }
  }, [globalAppsScriptUrl, quizDoc]);

  // Load existing spreadsheets in folder when entering Stage 5
  useEffect(() => {
    if (stage !== 5 || !token || !folderId) return;
    let cancelled = false;
    setIsLoadingSheets(true);
    getFolderContents(token, folderId)
      .then(({ sheets }) => {
        if (cancelled) return;
        const list = (sheets || []).map((s: any) => ({ id: s.id, name: s.name }));
        setFolderSheets(list);
        if (list.length > 0) {
          setConfig((prev) =>
            prev.selectedSheetId ? prev : { ...prev, selectedSheetId: list[0].id }
          );
        }
      })
      .catch(() => {
        if (!cancelled) setFolderSheets([]);
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSheets(false);
      });
    return () => {
      cancelled = true;
    };
  }, [stage, token, folderId]);

  const setPipelineProgress = (activeStep: number, detail?: string, errorAtStep?: number) => {
    setPipelineSteps(
      DEFAULT_PIPELINE_STEPS.map((item) => {
        if (errorAtStep !== undefined) {
          if (item.step < errorAtStep) return { ...item, status: 'done' };
          if (item.step === errorAtStep) return { ...item, status: 'error', detail };
          return { ...item, status: 'pending' };
        }
        if (item.step < activeStep) return { ...item, status: 'done' };
        if (item.step === activeStep) return { ...item, status: 'active', detail };
        return { ...item, status: 'pending' };
      })
    );
  };

  const markAllPipelineDone = () => {
    setPipelineSteps(DEFAULT_PIPELINE_STEPS.map((item) => ({ ...item, status: 'done' })));
  };

  const clearSavedDraft = () => {
    try {
      window.localStorage.removeItem(DRAFT_STORAGE_KEY);
    } catch {
      // Ignore
    }
    setSavedDraft(null);
    setDraftSavedAt(null);
  };

  const handleRestoreDraft = () => {
    if (!savedDraft) return;
    setQuizDoc(validateQuizDocument(savedDraft.doc));
    setConfig(savedDraft.config);
    setStage(savedDraft.stage >= 3 && savedDraft.stage <= 5 ? savedDraft.stage : 3);
    setAnswersConfirmed(false);
    setSavedDraft(null);
    setGlobalNotice({
      type: 'info',
      text: 'Đã khôi phục bản nháp đã lưu trước đó. Vui lòng rà soát lại trước khi tạo biểu mẫu.',
    });
  };

  const commitParsedDocument = (doc: ParsedQuizDocument, note?: string) => {
    const validated = validateQuizDocument(doc);
    setQuizDoc(validated);
    setConfig(
      buildDefaultConfig(
        validated.title || 'Bộ câu hỏi trắc nghiệm mới',
        validated.description || '',
        globalAppsScriptUrl
      )
    );
    setAnswersConfirmed(false);
    setSelectedGroupFilter('all');
    setStatusFilter('all');
    setSearchQuery('');
    setSuggestStatusMessage(null);
    setCreationError(null);
    setCreatedSummaries([]);
    setAnalysisLogNote(note || null);
    markAllPipelineDone();
    setStage(3);
  };

  const runDirectStructuredParser = (
    structuredText: string,
    fileName?: string,
    sourceFormat: ParsedQuizDocument['sourceFormat'] = 'text',
    note?: string
  ) => {
    setAnalysisError(null);
    setPipelineProgress(3, 'Đang tách nhóm câu hỏi và phương án theo cấu trúc...');
    const parsed = parseStructuredQuizText(structuredText, {
      sourceFileName: fileName,
      sourceFormat,
      extractionEngine: 'structured_docx_local',
    });
    if (parsed.questions.length === 0) {
      setPipelineProgress(
        4,
        'Không tìm thấy câu hỏi hợp lệ trong văn bản đã cung cấp.',
        4
      );
      setAnalysisError(
        'Không nhận diện được câu hỏi trắc nghiệm nào. Vui lòng kiểm tra định dạng (ví dụ "Câu 1: ...", "A. ...", "B. ...") hoặc chuyển sang chế độ phân tích AI.'
      );
      return;
    }
    commitParsedDocument(
      parsed,
      note || 'Đã đọc trực tiếp cấu trúc DOCX / văn bản (không dùng API AI).'
    );
  };

  const runAiExtractionPipeline = async (ctx: {
    fileName?: string;
    sourceFormat: ParsedQuizDocument['sourceFormat'];
    structuredText?: string;
    fileBase64?: string;
    mimeType?: string;
  }) => {
    setIsAnalyzing(true);
    setAnalysisError(null);
    setGlobalNotice(null);
    setLastSourceContext(ctx);
    setStage(2);

    try {
      setPipelineProgress(2, 'Đang gửi tài liệu đến hệ thống AI OCR tiếng Việt...');
      const response = await fetch('/api/gemini/parse-document', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: ctx.fileName,
          text: ctx.structuredText,
          fileBase64: ctx.fileBase64,
          mimeType: ctx.mimeType,
        }),
      });

      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        const msg =
          payload?.error ||
          `Máy chủ AI trả về lỗi (HTTP ${response.status}). Vui lòng thử lại.`;
        setPipelineProgress(3, msg, 3);
        setAnalysisError(msg);
        return;
      }

      setPipelineProgress(5, 'Đang đối chiếu bảng đáp án theo nhóm & số thứ tự câu...');
      let doc = buildQuizDocumentFromAiResult(payload, {
        sourceFileName: ctx.fileName,
        sourceFormat: ctx.sourceFormat,
        rawSourceText: ctx.structuredText,
        extractionEngine: 'gemini_ai',
      });

      // Hybrid cross-check ONLY when structured source text exists and AI missed answer-key entries
      let hybridNote: string | undefined;
      if (ctx.structuredText && doc.answerKeyEntries.length === 0) {
        const localCheck = parseStructuredQuizText(ctx.structuredText, {
          sourceFileName: ctx.fileName,
          sourceFormat: ctx.sourceFormat,
          extractionEngine: 'structured_docx_local',
        });
        if (localCheck.answerKeyEntries.length > 0) {
          doc = applyAnswerKeysAndValidate({
            ...doc,
            answerKeyEntries: localCheck.answerKeyEntries,
            extractionEngine: 'hybrid_ai_verified',
          });
          hybridNote = `AI kết hợp đối chiếu tự động phát hiện bổ sung ${localCheck.answerKeyEntries.length} mục đáp án từ bảng gốc.`;
        }
      }

      setPipelineProgress(7, 'Đang kiểm tra toàn vẹn câu hỏi, phương án và cảnh báo...');
      if (doc.questions.length === 0) {
        setPipelineProgress(
          4,
          'AI không tìm thấy câu hỏi trắc nghiệm nào trong tài liệu.',
          4
        );
        setAnalysisError(
          'AI không phát hiện được câu hỏi hợp lệ trong tài liệu này. Hãy kiểm tra lại chất lượng hình ảnh/PDF hoặc nội dung gốc.'
        );
        return;
      }

      commitParsedDocument(doc, hybridNote);
    } catch (err: any) {
      const msg =
        err?.message || 'Lỗi kết nối khi gọi dịch vụ AI phân tích tài liệu.';
      setPipelineProgress(2, msg, 2);
      setAnalysisError(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const processSelectedFile = async (file: File) => {
    setGlobalNotice(null);
    setAnalysisError(null);

    if (file.size > MAX_UPLOAD_SIZE_BYTES) {
      setGlobalNotice({
        type: 'error',
        text: `Tệp "${file.name}" vượt quá dung lượng tối đa 20MB. Vui lòng nén hoặc chia nhỏ tài liệu.`,
      });
      return;
    }

    const { format, mimeType } = detectDocumentFormat(file);

    if (format === 'unknown') {
      setGlobalNotice({
        type: 'error',
        text: `Định dạng tệp "${file.name}" chưa được hỗ trợ. Hỗ trợ: .docx, .pdf, .jpg, .jpeg, .png, .webp.`,
      });
      return;
    }

    if (format === 'doc') {
      setGlobalNotice({
        type: 'warning',
        text: 'Tệp Word cũ (.doc) dạng nhị phân chưa thể đọc tự động trực tiếp trên trình duyệt. Vui lòng mở bằng Microsoft Word/Google Docs và lưu sang định dạng .docx hoặc PDF để đạt độ chính xác cao nhất.',
      });
      return;
    }

    setStage(2);
    setIsAnalyzing(true);
    setPipelineProgress(1, `Đã nhận diện tệp "${file.name}" (${format.toUpperCase()})`);

    try {
      if (format === 'docx') {
        setPipelineProgress(2, 'Đang đọc cấu trúc DOCX (bảng biểu, in đậm, gạch chân, hình ảnh)...');
        const extracted = await extractRichDocx(file);
        const text = (extracted.structuredText || extracted.plainText || '').trim();
        if (!text) {
          setPipelineProgress(2, 'Tệp .docx không có nội dung văn bản đọc được.', 2);
          setAnalysisError(
            'Tệp .docx không chứa văn bản có thể trích xuất (có thể toàn bộ là ảnh chụp). Hãy chuyển tệp sang PDF hoặc ảnh để chạy AI OCR.'
          );
          setIsAnalyzing(false);
          return;
        }

        const ctx = {
          fileName: file.name,
          sourceFormat: 'docx' as const,
          structuredText: text,
        };
        setLastSourceContext(ctx);

        if (parserChoice === 'structured_local') {
          runDirectStructuredParser(
            text,
            file.name,
            'docx',
            `Đã đọc DOCX trực tiếp (${extracted.tableCount} bảng biểu, ${extracted.imageCount} hình ảnh ghi chú).`
          );
          setIsAnalyzing(false);
          return;
        }

        await runAiExtractionPipeline(ctx);
        return;
      }

      // PDF or Image -> Multimodal AI OCR
      setPipelineProgress(2, `Đang mã hóa tệp ${format.toUpperCase()} để gửi tới AI OCR...`);
      const base64 = await fileToBase64(file);
      const ctx = {
        fileName: file.name,
        sourceFormat: format as 'pdf' | 'image',
        fileBase64: base64,
        mimeType,
      };
      setLastSourceContext(ctx);
      await runAiExtractionPipeline(ctx);
    } catch (err: any) {
      const msg = err?.message || 'Không thể đọc tệp tài liệu đã chọn.';
      setPipelineProgress(2, msg, 2);
      setAnalysisError(msg);
      setIsAnalyzing(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
    e.target.value = '';
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      processSelectedFile(file);
    }
  };

  const handleAnalyzePaste = async () => {
    const trimmed = inputText.trim();
    if (!trimmed) {
      setGlobalNotice({
        type: 'warning',
        text: 'Vui lòng dán nội dung câu hỏi trước khi phân tích.',
      });
      return;
    }
    const ctx = {
      fileName: 'Văn bản dán trực tiếp',
      sourceFormat: 'text' as const,
      structuredText: trimmed,
    };
    setLastSourceContext(ctx);

    if (parserChoice === 'structured_local') {
      setStage(2);
      runDirectStructuredParser(trimmed, 'Văn bản dán trực tiếp', 'text');
      return;
    }

    await runAiExtractionPipeline(ctx);
  };

  const handleSwitchToDirectParser = () => {
    if (!lastSourceContext?.structuredText) return;
    setAnalysisError(null);
    runDirectStructuredParser(
      lastSourceContext.structuredText,
      lastSourceContext.fileName,
      lastSourceContext.sourceFormat,
      'Đã chuyển theo lựa chọn của bạn sang chế độ đọc cấu trúc trực tiếp.'
    );
  };

  // Helper: update document and re-run validation rules immediately
  const updateQuizDocument = (updater: (prev: ParsedQuizDocument) => ParsedQuizDocument) => {
    setQuizDoc((prev) => {
      if (!prev) return prev;
      return validateQuizDocument(updater(prev));
    });
    setAnswersConfirmed(false);
  };

  const handleUpdateQuestion = (id: string, patch: Partial<ParsedQuizQuestion>) => {
    updateQuizDocument((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q.id === id ? { ...q, ...patch } : q)),
    }));
  };

  const handleMoveQuestion = (id: string, direction: 'up' | 'down') => {
    updateQuizDocument((prev) => {
      const idx = prev.questions.findIndex((q) => q.id === id);
      if (idx === -1) return prev;
      const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (targetIdx < 0 || targetIdx >= prev.questions.length) return prev;
      const next = [...prev.questions];
      const temp = next[idx];
      next[idx] = next[targetIdx];
      next[targetIdx] = temp;
      return {
        ...prev,
        questions: next.map((item, i) => ({ ...item, globalOrder: i + 1 })),
      };
    });
  };

  const handleDeleteQuestion = (id: string) => {
    updateQuizDocument((prev) => ({
      ...prev,
      questions: prev.questions.filter((q) => q.id !== id),
    }));
  };

  const handleAddQuestion = (groupId?: string) => {
    updateQuizDocument((prev) => {
      const targetGroupId =
        groupId ||
        (selectedGroupFilter !== 'all' ? selectedGroupFilter : prev.groups[0]?.id) ||
        makeLocalId('grp');
      const existingInGroup = prev.questions.filter((q) => q.groupId === targetGroupId);
      const nextQuestion: ParsedQuizQuestion = {
        id: makeLocalId('q'),
        groupId: targetGroupId,
        orderInGroup: existingInGroup.length + 1,
        globalOrder: prev.questions.length + 1,
        sourceQuestionNumber: existingInGroup.length + 1,
        title: '',
        type: 'MULTIPLE_CHOICE',
        options: [
          { id: makeLocalId('opt'), label: 'A', text: '', confidence: 100 },
          { id: makeLocalId('opt'), label: 'B', text: '', confidence: 100 },
          { id: makeLocalId('opt'), label: 'C', text: '', confidence: 100 },
          { id: makeLocalId('opt'), label: 'D', text: '', confidence: 100 },
        ],
        correctAnswerIndices: [],
        correctAnswer: '',
        correctAnswers: [],
        points: config.fixedPointsValue || 1,
        required: config.requireAllQuestions,
        answerStatus: 'missing',
        answerSource: 'none',
        confidence: 100,
        optionConfidence: 100,
        answerConfidence: 0,
        rawExtractedText: '(Thêm thủ công)',
        warnings: [],
        excluded: false,
        notGraded: false,
        markedForReview: false,
      };
      return {
        ...prev,
        questions: [...prev.questions, nextQuestion],
      };
    });
  };

  const handleAddGroup = () => {
    updateQuizDocument((prev) => {
      const newGroup: QuizGroup = {
        id: makeLocalId('grp'),
        order: prev.groups.length + 1,
        title: `Nhóm câu hỏi ${prev.groups.length + 1}`,
      };
      return {
        ...prev,
        groups: [...prev.groups, newGroup],
      };
    });
  };

  const handleRenameGroup = (groupId: string, title: string) => {
    updateQuizDocument((prev) => ({
      ...prev,
      groups: prev.groups.map((g) => (g.id === groupId ? { ...g, title } : g)),
    }));
  };

  const handleApplyAiSuggestion = (questionId: string) => {
    updateQuizDocument((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => {
        if (q.id !== questionId || !q.aiSuggestedAnswerLabels?.length) return q;
        const matchedIndices = q.aiSuggestedAnswerLabels
          .map((lbl) =>
            q.options.findIndex(
              (o) => o.label.toUpperCase() === lbl.trim().toUpperCase()
            )
          )
          .filter((idx) => idx >= 0);
        if (matchedIndices.length === 0) return q;
        const finalIndices =
          q.type === 'CHECKBOX' ? Array.from(new Set(matchedIndices)).sort((a, b) => a - b) : [matchedIndices[0]];
        const correctTexts = finalIndices
          .map((i) => q.options[i]?.text)
          .filter((t): t is string => Boolean(t));
        return {
          ...q,
          correctAnswerIndices: finalIndices,
          correctAnswers: correctTexts,
          correctAnswer: correctTexts[0] || '',
          explanation: q.explanation || q.aiSuggestedExplanation || '',
          answerStatus: 'verified',
          answerSource: 'manual',
          answerKeyLabel: finalIndices.map((i) => q.options[i]?.label || OPTION_LABELS[i]).join(', '),
          answerConfidence: 90,
          notGraded: false,
          markedForReview: false,
        };
      }),
    }));
  };

  const handleRequestAiSuggestions = async () => {
    if (!quizDoc || isSuggestingAnswers) return;
    const targets = quizDoc.questions.filter(
      (q) =>
        !q.excluded &&
        !q.notGraded &&
        (q.type === 'MULTIPLE_CHOICE' || q.type === 'CHECKBOX' || q.type === 'DROP_DOWN') &&
        (q.answerStatus === 'missing' || q.answerStatus === 'needs_review')
    );

    if (targets.length === 0) {
      setSuggestStatusMessage(
        'Tất cả câu trắc nghiệm đang sử dụng đều đã có đáp án xác định.'
      );
      return;
    }

    setIsSuggestingAnswers(true);
    setSuggestStatusMessage(null);
    try {
      const res = await fetch('/api/gemini/suggest-answers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          questions: targets.map((q) => ({
            id: q.id,
            title: q.title,
            type: q.type,
            options: q.options.map((o) => ({ label: o.label, text: o.text })),
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSuggestStatusMessage(
          data?.error || 'Không thể lấy gợi ý đáp án từ AI. Vui lòng thử lại.'
        );
        return;
      }

      const suggestions: Array<{
        id: string;
        suggestedLabels: string[];
        explanation: string;
      }> = Array.isArray(data?.suggestions) ? data.suggestions : [];

      if (suggestions.length === 0) {
        setSuggestStatusMessage('AI không trả về đề xuất nào.');
        return;
      }

      const byId = new Map(suggestions.map((s) => [s.id, s]));
      updateQuizDocument((prev) => ({
        ...prev,
        questions: prev.questions.map((q) => {
          const sug = byId.get(q.id);
          if (!sug) return q;
          return {
            ...q,
            aiSuggestedAnswerLabels: sug.suggestedLabels,
            aiSuggestedExplanation: sug.explanation,
          };
        }),
      }));

      setSuggestStatusMessage(
        `Đã nhận ${suggestions.length} đề xuất tham khảo từ AI (hiển thị tách biệt màu tím). Đáp án chính thức chỉ thay đổi khi bạn chủ động nhấn "Áp dụng gợi ý".`
      );
    } catch (err: any) {
      setSuggestStatusMessage(
        err?.message || 'Lỗi kết nối khi yêu cầu gợi ý đáp án từ AI.'
      );
    } finally {
      setIsSuggestingAnswers(false);
    }
  };

  // Compute summary stats
  const stats = useMemo(() => {
    if (!quizDoc) {
      return {
        groupCount: 0,
        totalQuestions: 0,
        activeQuestions: 0,
        totalOptions: 0,
        verifiedCount: 0,
        needsReviewCount: 0,
        missingCount: 0,
        excludedCount: 0,
        warningCount: 0,
        errorCount: 0,
      };
    }
    const active = quizDoc.questions.filter((q) => !q.excluded);
    const totalOptions = active.reduce((sum, q) => sum + q.options.length, 0);
    const verifiedCount = active.filter((q) => q.answerStatus === 'verified').length;
    const needsReviewCount = active.filter((q) => q.answerStatus === 'needs_review').length;
    const missingCount = active.filter((q) => q.answerStatus === 'missing' && !q.notGraded).length;
    const excludedCount = quizDoc.questions.length - active.length;
    const warningCount = active.reduce((sum, q) => sum + q.warnings.length, 0);
    const errorCount = active.reduce(
      (sum, q) => sum + q.warnings.filter((w) => w.severity === 'error').length,
      0
    );

    return {
      groupCount: quizDoc.groups.length,
      totalQuestions: quizDoc.questions.length,
      activeQuestions: active.length,
      totalOptions,
      verifiedCount,
      needsReviewCount,
      missingCount,
      excludedCount,
      warningCount,
      errorCount,
    };
  }, [quizDoc]);

  // Compute smart natural-number point distribution map per active form
  const smartScoreAnalysis = useMemo(() => {
    const empty: {
      overall: SmartScoreResult | null;
      byGroup: Record<string, SmartScoreResult>;
      pointsMap: Record<string, number>;
      hasError: boolean;
      errorMessage: string | null;
      suggestedTotal: number | null;
    } = {
      overall: null,
      byGroup: {},
      pointsMap: {},
      hasError: false,
      errorMessage: null,
      suggestedTotal: null,
    };
    if (!quizDoc || !config.isQuizMode) return empty;
    if (config.quizScoreMode !== 'smart' && config.quizScoreMode !== 'equal') return empty;

    const strategy: SmartScoreStrategy = config.smartScoreStrategy || 'last';
    const isSeparate =
      config.outputMode === 'separate_per_group' && quizDoc.groups.length > 1;

    if (isSeparate) {
      const byGroup: Record<string, SmartScoreResult> = {};
      const pointsMap: Record<string, number> = {};
      let firstError: string | null = null;
      let firstSuggestion: number | null = null;

      quizDoc.groups.forEach((grp) => {
        const gradables = quizDoc.questions.filter(
          (q) => q.groupId === grp.id && !q.excluded && !q.notGraded
        );
        if (gradables.length === 0) return;
        const res = computeSmartPointDistribution(
          gradables.length,
          config.totalQuizPoints,
          strategy
        );
        byGroup[grp.id] = res;
        if (res.valid) {
          gradables.forEach((q, idx) => {
            pointsMap[q.id] = res.points[idx];
          });
        } else if (!firstError) {
          firstError = `Nhóm "${grp.title}": ${res.error}`;
          firstSuggestion = res.suggestedTotals[0] ?? 100;
        }
      });

      const allGradables = quizDoc.questions.filter((q) => !q.excluded && !q.notGraded);
      const overall = computeSmartPointDistribution(
        allGradables.length,
        config.totalQuizPoints,
        strategy
      );

      return {
        overall,
        byGroup,
        pointsMap,
        hasError: Boolean(firstError),
        errorMessage: firstError,
        suggestedTotal: firstSuggestion,
      };
    }

    const gradables = quizDoc.questions.filter((q) => !q.excluded && !q.notGraded);
    const overall = computeSmartPointDistribution(
      gradables.length,
      config.totalQuizPoints,
      strategy
    );
    const pointsMap: Record<string, number> = {};
    if (overall.valid) {
      gradables.forEach((q, idx) => {
        pointsMap[q.id] = overall.points[idx];
      });
    }

    return {
      overall,
      byGroup: {},
      pointsMap,
      hasError: !overall.valid,
      errorMessage: overall.error || null,
      suggestedTotal: overall.suggestedTotals[0] ?? 100,
    };
  }, [
    quizDoc,
    config.isQuizMode,
    config.quizScoreMode,
    config.totalQuizPoints,
    config.smartScoreStrategy,
    config.outputMode,
  ]);

  // Compute per-question points based on quizScoreMode
  const getComputedPoints = (q: ParsedQuizQuestion): number => {
    if (!config.isQuizMode || q.notGraded || q.excluded) return 0;
    if (config.quizScoreMode === 'fixed') return Math.max(0, Math.round(config.fixedPointsValue || 0));
    if (config.quizScoreMode === 'smart') {
      return smartScoreAnalysis.pointsMap[q.id] ?? 0;
    }
    if (config.quizScoreMode === 'equal') {
      const gradableCount =
        quizDoc?.questions.filter((item) => !item.excluded && !item.notGraded).length || 1;
      if (config.totalQuizPoints < gradableCount || !Number.isInteger(config.totalQuizPoints)) {
        return 0;
      }
      return Math.max(1, Math.round(config.totalQuizPoints / gradableCount));
    }
    return Math.max(0, Math.round(q.points || 0));
  };

  const totalComputedPoints = useMemo(() => {
    if (!quizDoc || !config.isQuizMode) return 0;
    return quizDoc.questions
      .filter((q) => !q.excluded && !q.notGraded)
      .reduce((sum, q) => sum + getComputedPoints(q), 0);
  }, [
    quizDoc,
    config.isQuizMode,
    config.quizScoreMode,
    config.fixedPointsValue,
    config.totalQuizPoints,
    smartScoreAnalysis,
  ]);

  // Filtered questions for Stage 3
  const filteredQuestions = useMemo(() => {
    if (!quizDoc) return [];
    const term = searchQuery.trim().toLowerCase();
    return quizDoc.questions.filter((q) => {
      if (selectedGroupFilter !== 'all' && q.groupId !== selectedGroupFilter) return false;
      if (statusFilter === 'warnings' && q.warnings.length === 0 && !q.markedForReview) return false;
      if (statusFilter === 'needs_review' && q.answerStatus !== 'needs_review') return false;
      if (statusFilter === 'missing' && (q.answerStatus !== 'missing' || q.notGraded)) return false;
      if (statusFilter === 'excluded' && !q.excluded) return false;
      if (term) {
        const hay = `${q.title} ${q.options.map((o) => o.text).join(' ')} ${q.sourceQuestionNumber || ''}`.toLowerCase();
        if (!hay.includes(term)) return false;
      }
      return true;
    });
  }, [quizDoc, selectedGroupFilter, statusFilter, searchQuery]);

  // Build Google Form items for a set of groups/questions
  const buildFormPayloadItems = (
    groupsToInclude: QuizGroup[],
    includeSectionHeaders: boolean
  ): { items: FormQuestionRESTInput[]; questionCount: number; pointsTotal: number } => {
    const items: FormQuestionRESTInput[] = [];
    let questionCount = 0;
    let pointsTotal = 0;

    groupsToInclude.forEach((grp) => {
      const grpQuestions = (quizDoc?.questions || []).filter(
        (q) => q.groupId === grp.id && !q.excluded
      );
      if (grpQuestions.length === 0) return;

      if (includeSectionHeaders && groupsToInclude.length > 1) {
        items.push({
          title: grp.title,
          type: 'SECTION',
          isSectionHeader: true,
          description: grp.description || undefined,
          required: false,
        });
      }

      grpQuestions.forEach((q) => {
        const pts = getComputedPoints(q);
        const isChoice =
          q.type === 'MULTIPLE_CHOICE' || q.type === 'CHECKBOX' || q.type === 'DROP_DOWN';
        const optionTexts: string[] | undefined = isChoice
          ? Array.from(new Set(q.options.map((o) => o.text.trim()).filter(Boolean)))
          : undefined;
        const correctList =
          q.notGraded || q.answerStatus === 'missing'
            ? []
            : q.correctAnswers.filter((t) => Boolean(t && t.trim()));

        items.push({
          title: q.title.trim() || `Câu hỏi ${questionCount + 1}`,
          type: q.type,
          options: optionTexts,
          required: q.required,
          points: config.isQuizMode ? pts : 0,
          correctAnswer: correctList[0] || undefined,
          correctAnswers: correctList.length > 0 ? correctList : undefined,
          explanation: q.explanation?.trim() || undefined,
        });
        questionCount += 1;
        pointsTotal += pts;
      });
    });

    return { items, questionCount, pointsTotal };
  };

  // Create one Google Form (either via Apps Script or Google Forms REST API)
  const executeSingleFormCreation = async (params: {
    formTitle: string;
    groupTitle?: string;
    description: string;
    items: FormQuestionRESTInput[];
    questionCount: number;
    pointsTotal: number;
    sheetIdToReuse?: string;
  }): Promise<CreatedFormSummary> => {
    const notes: string[] = [];

    if (config.useAppsScript && globalAppsScriptUrl) {
      const proxyRes = await fetch('/api/apps-script-proxy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: globalAppsScriptUrl.trim(),
          payload: {
            action: 'create_linked_docx_form',
            folderId,
            title: params.formTitle,
            description: params.description,
            sheetId: params.sheetIdToReuse || undefined,
            isQuiz: config.isQuizMode,
            shuffleQuestions: config.shuffleQuestions,
            collectEmail: config.collectEmail,
            questions: params.items,
          },
        }),
      });

      const data = await proxyRes.json().catch(() => ({}));
      if (!proxyRes.ok || data.status === 'error' || !data.formId) {
        throw new Error(
          data.error ||
            'Apps Script không phản hồi formId hợp lệ. Vui lòng kiểm tra mã Apps Script đã cập nhật phiên bản mới nhất chưa.'
        );
      }

      if (config.shuffleOptions) {
        notes.push('Google Apps Script không hỗ trợ xáo trộn riêng phương án; vui lòng bật thêm trong cài đặt Google Form nếu cần.');
      }

      const verifyRes = await verifyCreatedFormREST(token, data.formId);
      return {
        formId: data.formId,
        title: params.formTitle,
        groupTitle: params.groupTitle,
        questionCount: params.questionCount,
        totalPoints: params.pointsTotal,
        sheetId: data.sheetId,
        formEditUrl: `https://docs.google.com/forms/d/${data.formId}/edit`,
        formResponseUrl:
          verifyRes.responderUri ||
          data.responderUri ||
          `https://docs.google.com/forms/d/${data.formId}/viewform`,
        sheetUrl: data.sheetId
          ? `https://docs.google.com/spreadsheets/d/${data.sheetId}/edit`
          : undefined,
        method: 'apps_script',
        verification: verifyRes,
        notes: notes.length > 0 ? notes : undefined,
      };
    }

    // Google Forms REST API path
    const { formId, responderUri } = await createFormREST(token, params.formTitle);
    await addQuestionsREST(token, formId, params.items, params.description, {
      isQuiz: config.isQuizMode,
      shuffleOptions: config.shuffleOptions,
      collectEmail: config.collectEmail,
    });

    await moveFileToFolder(token, formId, folderId);

    let createdSheetId: string | undefined;
    if (config.sheetConnectionMode === 'create_new') {
      try {
        createdSheetId = await createSpreadsheetREST(
          token,
          `${params.formTitle} (Responses)`,
          folderId
        );
        notes.push(
          'Đã tạo tệp Google Sheet trong cùng thư mục. Khi dùng REST API trực tiếp, hãy mở tab Câu trả lời trên Google Form để bấm "Liên kết với Trang tính" nếu cần đồng bộ tự động.'
        );
      } catch {
        notes.push('Không thể tạo sẵn tệp Google Sheet kèm theo. Bạn vẫn có thể liên kết sau trong Google Form.');
      }
    } else if (config.sheetConnectionMode === 'link_existing' && config.selectedSheetId) {
      createdSheetId = config.selectedSheetId;
      notes.push('Google Forms REST API không tự gán liên kết đích sang Sheet sẵn có; vui lòng mở Form để xác nhận liên kết Sheet.');
    }

    if (config.shuffleQuestions) {
      notes.push('Google Forms REST API chưa hỗ trợ bật "Xáo trộn thứ tự câu hỏi"; hãy dùng Apps Script hoặc bật thủ công trong Cài đặt Form.');
    }

    const verifyRes = await verifyCreatedFormREST(token, formId);
    return {
      formId,
      title: params.formTitle,
      groupTitle: params.groupTitle,
      questionCount: params.questionCount,
      totalPoints: params.pointsTotal,
      sheetId: createdSheetId,
      formEditUrl: `https://docs.google.com/forms/d/${formId}/edit`,
      formResponseUrl: verifyRes.responderUri || responderUri || `https://docs.google.com/forms/d/${formId}/viewform`,
      sheetUrl: createdSheetId
        ? `https://docs.google.com/spreadsheets/d/${createdSheetId}/edit`
        : undefined,
      method: 'google_forms_rest',
      verification: verifyRes,
      notes: notes.length > 0 ? notes : undefined,
    };
  };

  const handleCreateGoogleForms = async () => {
    if (!quizDoc || isCreatingRef.current) return;
    if (!answersConfirmed) {
      setCreationError(
        'Vui lòng quay lại Bước 4 và tích xác nhận danh sách đáp án trước khi tạo Google Form.'
      );
      return;
    }

    const activeQuestions = quizDoc.questions.filter((q) => !q.excluded);
    if (activeQuestions.length === 0) {
      setCreationError('Không còn câu hỏi nào đang được chọn để tạo biểu mẫu.');
      return;
    }

    if (
      config.isQuizMode &&
      (config.quizScoreMode === 'smart' || config.quizScoreMode === 'equal') &&
      smartScoreAnalysis.hasError
    ) {
      setCreationError(
        smartScoreAnalysis.errorMessage ||
          'Tổng điểm hiện tại không thể phân phối thành số tự nhiên trên Google Forms. Vui lòng đổi ngưỡng tổng điểm sang 100.'
      );
      return;
    }

    isCreatingRef.current = true;
    setIsCreating(true);
    setCreationError(null);
    setGlobalNotice(null);

    try {
      const fullDescription = [
        config.formDescription.trim(),
        config.timeLimitNote.trim() ? `Thời gian làm bài: ${config.timeLimitNote.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n');

      const results: CreatedFormSummary[] = [];

      if (config.outputMode === 'separate_per_group' && quizDoc.groups.length > 1) {
        const activeGroups = quizDoc.groups.filter((g) =>
          quizDoc.questions.some((q) => q.groupId === g.id && !q.excluded)
        );
        for (let i = 0; i < activeGroups.length; i++) {
          const grp = activeGroups[i];
          setCreationProgressText(
            `Đang tạo biểu mẫu ${i + 1}/${activeGroups.length}: ${grp.title}...`
          );
          const { items, questionCount, pointsTotal } = buildFormPayloadItems([grp], false);
          const title = `${config.formTitle.trim() || 'Bài kiểm tra'} — ${grp.title}`;
          const summary = await executeSingleFormCreation({
            formTitle: title,
            groupTitle: grp.title,
            description: [grp.description || '', fullDescription].filter(Boolean).join('\n'),
            items,
            questionCount,
            pointsTotal,
            sheetIdToReuse:
              config.sheetConnectionMode === 'link_existing' && config.selectedSheetId
                ? config.selectedSheetId
                : undefined,
          });
          results.push(summary);
        }
      } else {
        setCreationProgressText('Đang tạo Google Form và đối soát câu hỏi sau khi xuất bản...');
        const { items, questionCount, pointsTotal } = buildFormPayloadItems(
          quizDoc.groups,
          true
        );
        const summary = await executeSingleFormCreation({
          formTitle: config.formTitle.trim() || quizDoc.title || 'Bộ câu hỏi trắc nghiệm',
          description: fullDescription,
          items,
          questionCount,
          pointsTotal,
          sheetIdToReuse:
            config.sheetConnectionMode === 'link_existing' && config.selectedSheetId
              ? config.selectedSheetId
              : undefined,
        });
        results.push(summary);
      }

      setCreatedSummaries(results);
      clearSavedDraft();
      setStage(6);
      onSuccess();
    } catch (err: any) {
      setCreationError(
        err?.message || 'Đã xảy ra lỗi khi tạo Google Form. Vui lòng kiểm tra kết nối hoặc quyền truy cập.'
      );
    } finally {
      isCreatingRef.current = false;
      setIsCreating(false);
      setCreationProgressText('');
    }
  };

  const handleCopy = async (key: string, text: string) => {
    const ok = await copyTextSafely(text);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    }
  };

  const handleResetAll = () => {
    setStage(1);
    setQuizDoc(null);
    setInputText('');
    setLastSourceContext(null);
    setAnalysisError(null);
    setAnalysisLogNote(null);
    setCreationError(null);
    setCreatedSummaries([]);
    setAnswersConfirmed(false);
    setGlobalNotice(null);
    setSuggestStatusMessage(null);
    setPipelineSteps(DEFAULT_PIPELINE_STEPS.map((s) => ({ ...s })));
  };

  const canNavigateToStage = (target: WorkflowStage): boolean => {
    if (target === 1) return !isAnalyzing && !isCreating;
    if (target === 2) return false;
    if (target === 3 || target === 4) return Boolean(quizDoc) && !isCreating;
    if (target === 5) return Boolean(quizDoc) && answersConfirmed && !isCreating;
    if (target === 6) return createdSummaries.length > 0;
    return false;
  };

  const renderStageStepper = () => (
    <div className="bg-white rounded-2xl border border-slate-200 p-3 sm:p-4 shadow-[var(--shadow-card)] overflow-x-auto">
      <div className="flex items-center justify-between gap-2 min-w-[600px]">
        {STAGE_ITEMS.map((item, idx) => {
          const isCurrent = stage === item.id;
          const isDone =
            stage > item.id || (item.id === 6 && createdSummaries.length > 0);
          const clickable = canNavigateToStage(item.id);
          return (
            <React.Fragment key={item.id}>
              <button
                type="button"
                disabled={!clickable}
                onClick={() => clickable && setStage(item.id)}
                className={`flex items-center gap-2 px-2.5 py-2 rounded-xl text-left transition-colors shrink-0 ${
                  isCurrent
                    ? 'bg-[#0F766E] text-white'
                    : isDone
                    ? 'bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1] hover:bg-[#CCFBF1]/60'
                    : 'bg-slate-50 text-slate-400 border border-slate-200/80'
                } ${clickable ? 'cursor-pointer' : 'cursor-default'}`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    isCurrent
                      ? 'bg-white/20 text-white'
                      : isDone
                      ? 'bg-[#0F766E] text-white'
                      : 'bg-slate-200 text-slate-500'
                  }`}
                >
                  {isDone && !isCurrent ? <Check className="h-3.5 w-3.5" /> : item.short}
                </span>
                <span className="text-xs font-semibold whitespace-nowrap">{item.label}</span>
              </button>
              {idx < STAGE_ITEMS.length - 1 && (
                <div
                  className={`h-px flex-1 min-w-[12px] ${
                    stage > item.id ? 'bg-[#0F766E]' : 'bg-slate-200'
                  }`}
                />
              )}
            </React.Fragment>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="max-w-6xl mx-auto space-y-5 sm:space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="p-3 bg-[#101B2D] text-[#14B8A6] rounded-2xl shrink-0">
            <Sparkles className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-lg sm:text-xl font-bold text-[#172B3A]">
              Chuyển đổi Tài liệu sang Google Form Trắc nghiệm (AI OCR)
            </h2>
            <p className="text-xs sm:text-sm text-[#64748B] mt-0.5 leading-relaxed">
              Hỗ trợ DOCX, PDF, ảnh chụp đề thi (JPG/PNG/WEBP) và văn bản dán trực tiếp • Lưu vào thư mục:{' '}
              <strong className="text-[#0F766E]">{folderName}</strong>
            </p>
          </div>
        </div>

        {(quizDoc || stage > 1) && (
          <button
            type="button"
            onClick={handleResetAll}
            disabled={isAnalyzing || isCreating}
            className="min-h-[38px] px-3.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-50"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>Tạo mới từ tài liệu khác</span>
          </button>
        )}
      </div>

      {/* 6-Stage Stepper */}
      {renderStageStepper()}

      {/* Draft auto-recovery notice on Stage 1 */}
      {stage === 1 && savedDraft && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <ClipboardCheck className="h-5 w-5 text-indigo-600 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm min-w-0">
              <p className="font-bold text-indigo-950">
                Phát hiện bản nháp chưa hoàn tất ({savedDraft.doc.questions.length} câu hỏi)
              </p>
              <p className="text-indigo-800 mt-0.5 truncate">
                {savedDraft.doc.title || savedDraft.doc.sourceFileName || 'Tài liệu trước đó'} • Lưu lúc{' '}
                {new Date(savedDraft.savedAt).toLocaleString('vi-VN')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={clearSavedDraft}
              className="min-h-[36px] px-3 py-1.5 rounded-xl border border-indigo-200 bg-white text-xs font-semibold text-slate-600 hover:bg-slate-50 cursor-pointer"
            >
              Bỏ qua
            </button>
            <button
              type="button"
              onClick={handleRestoreDraft}
              className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-xs font-semibold text-white cursor-pointer"
            >
              Khôi phục bản nháp
            </button>
          </div>
        </div>
      )}

      {/* Global inline notice */}
      {globalNotice && (
        <div
          className={`rounded-2xl p-4 border flex items-start justify-between gap-3 text-xs sm:text-sm ${
            globalNotice.type === 'error'
              ? 'bg-red-50 border-red-200 text-red-800'
              : globalNotice.type === 'warning'
              ? 'bg-amber-50 border-amber-200 text-amber-900'
              : globalNotice.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-blue-50 border-blue-200 text-blue-900'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
            <p className="leading-relaxed font-medium">{globalNotice.text}</p>
          </div>
          <button
            type="button"
            onClick={() => setGlobalNotice(null)}
            className="text-xs font-bold underline shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        {/* ======================== STAGE 1: UPLOAD ======================== */}
        {stage === 1 && (
          <motion.div
            key="stage-1"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            transition={{ duration: 0.2 }}
            className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden"
          >
            <div className="border-b border-slate-200 flex p-2 bg-[#F8FAFC] gap-1.5">
              <button
                type="button"
                onClick={() => setSourceType('upload')}
                className={`flex-1 min-h-[44px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  sourceType === 'upload'
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'text-[#64748B] hover:text-[#172B3A] hover:bg-white'
                }`}
              >
                <UploadCloud className="h-4 w-4 shrink-0" />
                <span>Tải tệp (.docx / .pdf / ảnh)</span>
              </button>
              <button
                type="button"
                onClick={() => setSourceType('paste')}
                className={`flex-1 min-h-[44px] py-2.5 px-3 rounded-xl text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer ${
                  sourceType === 'paste'
                    ? 'bg-[#0F766E] text-white shadow-sm'
                    : 'text-[#64748B] hover:text-[#172B3A] hover:bg-white'
                }`}
              >
                <FileText className="h-4 w-4 shrink-0" />
                <span>Dán văn bản trực tiếp</span>
              </button>
            </div>

            <div className="p-4 sm:p-6 md:p-8 space-y-6">
              {/* Engine Selector */}
              <div className="bg-[#F8FAFC] border border-slate-200 p-4 rounded-2xl">
                <span className="text-xs font-bold text-[#172B3A] block mb-3">
                  Chọn cơ chế bóc tách & nhận diện
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setParserChoice('ai')}
                    className={`p-3.5 sm:p-4 rounded-xl border text-left transition-colors flex items-start gap-3 cursor-pointer ${
                      parserChoice === 'ai'
                        ? 'bg-[#F0FDFA] border-[#0F766E] ring-1 ring-[#0F766E]'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        parserChoice === 'ai' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        AI Đa phương thức + Đối soát cấu trúc (Khuyên dùng)
                      </span>
                      <span className="text-xs text-[#64748B] leading-relaxed block mt-0.5">
                        Đọc hiểu ngữ cảnh, OCR PDF/ảnh scan, tách nhóm câu hỏi và đối chiếu bảng đáp án theo số thứ tự.
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setParserChoice('structured_local')}
                    className={`p-3.5 sm:p-4 rounded-xl border text-left transition-colors flex items-start gap-3 cursor-pointer ${
                      parserChoice === 'structured_local'
                        ? 'bg-[#F0FDFA] border-[#0F766E] ring-1 ring-[#0F766E]'
                        : 'bg-white border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        parserChoice === 'structured_local'
                          ? 'bg-[#0F766E] text-white'
                          : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      <Settings className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        Đọc cấu trúc DOCX / Văn bản trực tiếp
                      </span>
                      <span className="text-xs text-[#64748B] leading-relaxed block mt-0.5">
                        Phân tích trực tiếp trên trình duyệt (chỉ áp dụng cho .docx và văn bản dán), không gửi lên API AI.
                      </span>
                    </div>
                  </button>
                </div>
              </div>

              {sourceType === 'upload' ? (
                <div
                  onDragEnter={handleDrag}
                  onDragOver={handleDrag}
                  onDragLeave={handleDrag}
                  onDrop={handleDrop}
                  onClick={() => fileInputRef.current?.click()}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      fileInputRef.current?.click();
                    }
                  }}
                  className={`border-2 border-dashed rounded-2xl p-8 sm:p-10 flex flex-col items-center justify-center text-center cursor-pointer transition-colors ${
                    dragActive
                      ? 'border-[#0F766E] bg-[#F0FDFA]'
                      : 'border-slate-300 hover:border-[#14B8A6] hover:bg-[#F8FAFC] bg-white'
                  }`}
                >
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleFileChange}
                    accept=".docx,.doc,.pdf,.jpg,.jpeg,.png,.webp"
                    className="hidden"
                  />
                  <div className="p-3.5 bg-[#F0FDFA] rounded-2xl text-[#0F766E] w-fit mx-auto border border-[#CCFBF1] mb-3">
                    <UploadCloud className="h-8 w-8" />
                  </div>
                  <p className="font-semibold text-[#172B3A] text-sm sm:text-base">
                    Kéo thả hoặc nhấn để chọn tài liệu câu hỏi
                  </p>
                  <p className="text-[#64748B] text-xs mt-1 max-w-md leading-relaxed">
                    Hỗ trợ bảo toàn dấu tiếng Việt, thuật ngữ y tế, bảng biểu đáp án và đánh dấu in đậm / gạch chân. Dung lượng tối đa 20MB.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2 mt-4">
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200">
                      <FileText className="h-3 w-3" /> .DOCX
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                      <FileText className="h-3 w-3" /> .PDF (chữ / scan)
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                      <FileImage className="h-3 w-3" /> .JPG / .PNG / .WEBP
                    </span>
                  </div>
                  <p className="text-[11px] text-[#64748B] mt-3">
                    Lưu ý: Tệp Word nhị phân cũ <strong>.doc</strong> cần lưu sang <strong>.docx</strong> hoặc <strong>.pdf</strong> trước khi tải lên.
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  <label className="text-xs font-semibold text-[#172B3A] block">
                    Dán toàn bộ nội dung bộ câu hỏi (có thể kèm nhiều phần và bảng đáp án ở cuối):
                  </label>
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    rows={11}
                    placeholder={`Ví dụ:\nLƯỢNG GIÁ ĐẦU VÀO\nCâu 1: ...?\nA. ...\nB. ...\nC. ...\nD. ...\n\nĐÁP ÁN\n1A – 2A – 3D – 4D ...`}
                    className="w-full p-4 border border-slate-200 rounded-xl font-mono text-xs sm:text-sm text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none resize-y"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleAnalyzePaste}
                      disabled={isAnalyzing || !inputText.trim()}
                      className="min-h-[44px] w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:bg-slate-300 cursor-pointer"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>Phân tích nội dung</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        )}

        {/* ======================== STAGE 2: ANALYZING PIPELINE ======================== */}
        {stage === 2 && (
          <motion.div
            key="stage-2"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-8 shadow-[var(--shadow-card)] space-y-6"
          >
            <div className="flex items-start gap-3">
              {analysisError ? (
                <div className="p-2.5 rounded-xl bg-red-50 text-red-600 border border-red-200 shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
              ) : (
                <div className="p-2.5 rounded-xl bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1] shrink-0">
                  <Loader2 className="h-5 w-5 animate-spin" />
                </div>
              )}
              <div>
                <h3 className="font-display font-bold text-base sm:text-lg text-[#172B3A]">
                  {analysisError
                    ? 'Quá trình phân tích gặp sự cố'
                    : 'Đang đọc hiểu và đối soát cấu trúc tài liệu...'}
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B] mt-0.5">
                  {lastSourceContext?.fileName
                    ? `Tệp nguồn: ${lastSourceContext.fileName}`
                    : 'Vui lòng giữ mở trang trong giây lát.'}
                </p>
              </div>
            </div>

            {/* Real 8-step Pipeline Checklist */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {pipelineSteps.map((s) => (
                <div
                  key={s.step}
                  className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                    s.status === 'done'
                      ? 'bg-emerald-50/60 border-emerald-200 text-emerald-900'
                      : s.status === 'active'
                      ? 'bg-[#F0FDFA] border-[#0F766E] text-[#172B3A]'
                      : s.status === 'error'
                      ? 'bg-red-50 border-red-300 text-red-900'
                      : 'bg-slate-50 border-slate-200 text-slate-400'
                  }`}
                >
                  <span className="shrink-0 mt-0.5">
                    {s.status === 'done' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    ) : s.status === 'active' ? (
                      <Loader2 className="h-4 w-4 text-[#0F766E] animate-spin" />
                    ) : s.status === 'error' ? (
                      <AlertCircle className="h-4 w-4 text-red-600" />
                    ) : (
                      <span className="w-4 h-4 rounded-full border border-slate-300 inline-flex items-center justify-center text-[10px] font-bold">
                        {s.step}
                      </span>
                    )}
                  </span>
                  <div className="min-w-0">
                    <p className="font-semibold">{s.label}</p>
                    {s.detail && <p className="mt-0.5 opacity-90 break-words">{s.detail}</p>}
                  </div>
                </div>
              ))}
            </div>

            {/* Honest Error Box — Never silently fakes AI results */}
            {analysisError && (
              <div className="bg-red-50 border border-red-200 rounded-2xl p-4 space-y-4">
                <div className="text-xs sm:text-sm text-red-900 space-y-1">
                  <p className="font-bold">Chi tiết lỗi từ hệ thống:</p>
                  <p className="leading-relaxed">{analysisError}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => lastSourceContext && runAiExtractionPipeline(lastSourceContext)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Thử lại bằng AI</span>
                  </button>
                  {lastSourceContext?.structuredText && (
                    <button
                      type="button"
                      onClick={handleSwitchToDirectParser}
                      className="min-h-[40px] px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-[#172B3A] text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Chuyển sang đọc cấu trúc trực tiếp (không dùng AI)</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setStage(1)}
                    className="min-h-[40px] px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                  >
                    Quay lại chọn tài liệu khác
                  </button>
                </div>
              </div>
            )}
          </motion.div>
        )}

        {/* ======================== STAGE 3: REVIEW & EDIT QUESTIONS ======================== */}
        {stage === 3 && quizDoc && (
          <motion.div
            key="stage-3"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-5"
          >
            {/* Extraction Meta + KPI Strip */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-lg font-semibold bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1]">
                    {quizDoc.extractionEngine === 'gemini_ai'
                      ? 'Nguồn đọc: AI Đa phương thức Gemini'
                      : quizDoc.extractionEngine === 'hybrid_ai_verified'
                      ? 'Nguồn đọc: AI + Đối chiếu cấu trúc tự động'
                      : 'Nguồn đọc: Trình đọc cấu trúc trực tiếp'}
                  </span>
                  {quizDoc.sourceFileName && (
                    <span className="text-[#64748B] font-medium truncate max-w-[260px]">
                      {quizDoc.sourceFileName}
                    </span>
                  )}
                  {draftSavedAt && (
                    <span className="text-[11px] text-slate-400">
                      • Đã lưu nháp {new Date(draftSavedAt).toLocaleTimeString('vi-VN')}
                    </span>
                  )}
                </div>
                <span
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                    stats.errorCount > 0
                      ? 'bg-red-50 text-red-700 border-red-200'
                      : stats.needsReviewCount > 0 || stats.missingCount > 0
                      ? 'bg-amber-50 text-amber-800 border-amber-200'
                      : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  }`}
                >
                  {stats.errorCount > 0
                    ? `${stats.errorCount} lỗi cần sửa`
                    : stats.needsReviewCount > 0 || stats.missingCount > 0
                    ? 'Cần rà soát đáp án'
                    : 'Sẵn sàng xác nhận'}
                </span>
              </div>

              {analysisLogNote && (
                <div className="bg-blue-50 border border-blue-200 rounded-xl px-3.5 py-2.5 text-xs text-blue-900">
                  {analysisLogNote}
                </div>
              )}

              {/* KPI Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                {[
                  { label: 'Nhóm / Phần', value: stats.groupCount, cls: 'text-[#172B3A]' },
                  { label: 'Câu hỏi dùng', value: stats.activeQuestions, cls: 'text-[#0F766E]' },
                  { label: 'Tổng phương án', value: stats.totalOptions, cls: 'text-[#172B3A]' },
                  { label: 'Đã xác định ĐA', value: stats.verifiedCount, cls: 'text-emerald-700' },
                  { label: 'Cần kiểm tra', value: stats.needsReviewCount, cls: 'text-amber-700' },
                  { label: 'Chưa có đáp án', value: stats.missingCount, cls: 'text-red-600' },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="rounded-xl bg-[#F8FAFC] border border-slate-200/80 p-3 text-center"
                  >
                    <p className={`font-display font-bold text-xl tabular-nums ${kpi.cls}`}>
                      {kpi.value}
                    </p>
                    <p className="text-[11px] font-medium text-[#64748B] mt-0.5">{kpi.label}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* Document-Level Warnings */}
            {quizDoc.documentWarnings.length > 0 && (
              <div className="bg-amber-50 border border-amber-200 rounded-2xl overflow-hidden">
                <button
                  type="button"
                  onClick={() => setShowDocWarnings((prev) => !prev)}
                  className="w-full px-4 py-3 flex items-center justify-between text-left text-xs sm:text-sm font-bold text-amber-950 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span>Cảnh báo toàn tài liệu ({quizDoc.documentWarnings.length})</span>
                  </span>
                  <span className="text-xs underline">
                    {showDocWarnings ? 'Thu gọn' : 'Xem chi tiết'}
                  </span>
                </button>
                {showDocWarnings && (
                  <div className="px-4 pb-3.5 space-y-1.5">
                    {quizDoc.documentWarnings.map((w, idx) => (
                      <div
                        key={idx}
                        className={`text-xs px-3 py-2 rounded-xl border ${
                          w.severity === 'error'
                            ? 'bg-red-50 border-red-200 text-red-800'
                            : w.severity === 'warning'
                            ? 'bg-white border-amber-200 text-amber-900'
                            : 'bg-blue-50 border-blue-200 text-blue-900'
                        }`}
                      >
                        {w.message}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Editable Title & Description */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-semibold text-[#64748B] block mb-1">
                  Tiêu đề bộ câu hỏi
                </label>
                <input
                  type="text"
                  value={config.formTitle}
                  onChange={(e) => {
                    const v = e.target.value;
                    setConfig((prev) => ({ ...prev, formTitle: v }));
                    setQuizDoc((prev) => (prev ? { ...prev, title: v } : prev));
                  }}
                  className="w-full min-h-[42px] px-3.5 py-2 border border-slate-200 rounded-xl text-sm font-semibold text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                />
              </div>
              <div>
                <label className="text-xs font-semibold text-[#64748B] block mb-1">
                  Mô tả / hướng dẫn chung
                </label>
                <input
                  type="text"
                  value={config.formDescription}
                  onChange={(e) => {
                    const v = e.target.value;
                    setConfig((prev) => ({ ...prev, formDescription: v }));
                    setQuizDoc((prev) => (prev ? { ...prev, description: v } : prev));
                  }}
                  placeholder="Hướng dẫn làm bài, số hiệu thông tư..."
                  className="w-full min-h-[42px] px-3.5 py-2 border border-slate-200 rounded-xl text-sm text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                />
              </div>
            </div>

            {/* Filters & Group Actions */}
            <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px]">
                  <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Tìm nội dung câu hỏi, phương án..."
                    className="w-full min-h-[38px] pl-9 pr-3 py-1.5 border border-slate-200 rounded-xl text-xs bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <select
                  value={selectedGroupFilter}
                  onChange={(e) => setSelectedGroupFilter(e.target.value)}
                  className="min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold text-[#172B3A] bg-[#F8FAFC] focus:border-[#0F766E] focus:outline-none cursor-pointer"
                >
                  <option value="all">Tất cả nhóm ({quizDoc.groups.length})</option>
                  {quizDoc.groups.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.title}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as QuestionFilter)}
                  className="min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold text-[#172B3A] bg-[#F8FAFC] focus:border-[#0F766E] focus:outline-none cursor-pointer"
                >
                  <option value="all">Mọi trạng thái</option>
                  <option value="warnings">Có cảnh báo / đánh dấu</option>
                  <option value="needs_review">Đáp án cần kiểm tra</option>
                  <option value="missing">Chưa có đáp án</option>
                  <option value="excluded">Đã loại tạm ({stats.excludedCount})</option>
                </select>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAddGroup}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <FolderPlus className="h-3.5 w-3.5" />
                  <span>Thêm nhóm</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleAddQuestion()}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Thêm câu hỏi</span>
                </button>
              </div>
            </div>

            {/* Grouped Editable Question Cards */}
            <div className="space-y-6">
              {quizDoc.groups
                .filter((g) => selectedGroupFilter === 'all' || g.id === selectedGroupFilter)
                .map((grp) => {
                  const grpQuestions = filteredQuestions.filter((q) => q.groupId === grp.id);
                  if (
                    grpQuestions.length === 0 &&
                    (searchQuery || statusFilter !== 'all')
                  ) {
                    return null;
                  }
                  return (
                    <div key={grp.id} className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                        <div className="flex items-center gap-2 flex-1 min-w-[220px]">
                          <Layers className="h-4 w-4 text-[#0F766E] shrink-0" />
                          <input
                            type="text"
                            value={grp.title}
                            onChange={(e) => handleRenameGroup(grp.id, e.target.value)}
                            className="flex-1 min-h-[36px] px-2.5 py-1 rounded-lg border border-transparent hover:border-slate-300 focus:border-[#0F766E] focus:bg-white bg-transparent font-display font-bold text-sm sm:text-base text-[#172B3A] focus:outline-none"
                          />
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-semibold text-[#64748B]">
                            {grpQuestions.length} câu hiển thị
                          </span>
                          <button
                            type="button"
                            onClick={() => handleAddQuestion(grp.id)}
                            className="text-xs font-semibold text-[#0F766E] hover:underline inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Thêm câu vào nhóm</span>
                          </button>
                        </div>
                      </div>

                      {grpQuestions.length === 0 ? (
                        <div className="bg-slate-50 border border-dashed border-slate-300 rounded-2xl p-6 text-center text-xs text-[#64748B]">
                          Nhóm này chưa có câu hỏi nào. Nhấn &quot;Thêm câu vào nhóm&quot; để bổ sung.
                        </div>
                      ) : (
                        <div className="space-y-3.5">
                          {grpQuestions.map((q, idx) => {
                            const globalIdx = quizDoc.questions.findIndex((item) => item.id === q.id);
                            return (
                              <QuizQuestionEditorCard
                                key={q.id}
                                question={q}
                                displayIndex={idx}
                                isFirstInList={globalIdx === 0}
                                isLastInList={globalIdx === quizDoc.questions.length - 1}
                                computedPoints={getComputedPoints(q)}
                                isQuizMode={config.isQuizMode}
                                onUpdate={handleUpdateQuestion}
                                onMove={handleMoveQuestion}
                                onDelete={handleDeleteQuestion}
                                onApplyAiSuggestion={handleApplyAiSuggestion}
                              />
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
            </div>

            {/* Bottom Navigation Bar */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStage(1)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#172B3A] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Chọn tài liệu khác</span>
              </button>
              <button
                type="button"
                onClick={() => setStage(4)}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>Tiếp tục: Xác nhận đáp án</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}

        {/* ======================== STAGE 4: ANSWER KEY CONFIRMATION MATRIX ======================== */}
        {stage === 4 && quizDoc && (
          <motion.div
            key="stage-4"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-5"
          >
            {/* Header & Optional AI Suggestion Action */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-[var(--shadow-card)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="font-display font-bold text-base sm:text-lg text-[#172B3A] flex items-center gap-2">
                  <ShieldCheck className="h-5 w-5 text-[#0F766E]" />
                  <span>Bảng đối chiếu & Xác nhận đáp án trước khi xuất bản</span>
                </h3>
                <p className="text-xs sm:text-sm text-[#64748B]">
                  Đáp án chỉ được đánh dấu <strong>Đã xác định</strong> khi trích xuất từ tài liệu gốc hoặc được bạn chọn trực tiếp. Hệ thống tuyệt đối không tự điền đáp án chính thức.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestAiSuggestions}
                disabled={isSuggestingAnswers}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:bg-slate-300"
              >
                {isSuggestingAnswers ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Sparkles className="h-4 w-4" />
                )}
                <span>Đề xuất đáp án tham khảo bằng AI</span>
              </button>
            </div>

            {suggestStatusMessage && (
              <div className="bg-indigo-50 border border-indigo-200 rounded-xl px-4 py-3 text-xs sm:text-sm text-indigo-900">
                {suggestStatusMessage}
              </div>
            )}

            {/* Answer-Key Matrix per Group */}
            <div className="space-y-4">
              {quizDoc.groups.map((grp) => {
                const grpQuestions = quizDoc.questions.filter((q) => q.groupId === grp.id);
                if (grpQuestions.length === 0) return null;
                return (
                  <div
                    key={grp.id}
                    className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden"
                  >
                    <div className="px-4 py-3 bg-[#101B2D] text-white flex flex-wrap items-center justify-between gap-2">
                      <span className="font-display font-bold text-sm">{grp.title}</span>
                      <span className="text-[11px] font-mono text-slate-300">
                        {grpQuestions.filter((q) => !q.excluded && q.answerStatus === 'verified').length}/
                        {grpQuestions.filter((q) => !q.excluded).length} câu đã xác định đáp án
                      </span>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left border-collapse min-w-[680px]">
                        <thead>
                          <tr className="bg-[#F8FAFC] border-b border-slate-200 text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                            <th className="py-2.5 px-3 w-16">Câu</th>
                            <th className="py-2.5 px-3">Nội dung rút gọn</th>
                            <th className="py-2.5 px-3 w-48">Chọn đáp án đúng</th>
                            <th className="py-2.5 px-3 w-36">Trạng thái</th>
                            <th className="py-2.5 px-3 w-40 text-right">Thao tác nhanh</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 text-xs">
                          {grpQuestions.map((q, idx) => {
                            const isChoice =
                              q.type === 'MULTIPLE_CHOICE' ||
                              q.type === 'CHECKBOX' ||
                              q.type === 'DROP_DOWN';
                            const labelSummary = getCorrectAnswerLabels(q);
                            return (
                              <tr
                                key={q.id}
                                className={
                                  q.excluded
                                    ? 'bg-slate-50 opacity-60'
                                    : q.answerStatus === 'missing' && !q.notGraded
                                    ? 'bg-red-50/30'
                                    : q.answerStatus === 'needs_review'
                                    ? 'bg-amber-50/40'
                                    : ''
                                }
                              >
                                <td className="py-2.5 px-3 font-mono font-bold text-[#172B3A]">
                                  {q.sourceQuestionNumber ?? idx + 1}
                                </td>
                                <td className="py-2.5 px-3 max-w-md">
                                  <p className="text-[#172B3A] font-medium line-clamp-2">
                                    {q.title || '(Chưa có nội dung)'}
                                  </p>
                                  {q.aiSuggestedAnswerLabels && q.aiSuggestedAnswerLabels.length > 0 && (
                                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-indigo-800 bg-indigo-50 border border-indigo-200 rounded-lg px-2 py-1">
                                      <span>
                                        Gợi ý AI: <strong>{q.aiSuggestedAnswerLabels.join(', ')}</strong>
                                        {q.aiSuggestedExplanation ? ` — ${q.aiSuggestedExplanation}` : ''}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleApplyAiSuggestion(q.id)}
                                        className="font-bold text-indigo-700 underline cursor-pointer shrink-0"
                                      >
                                        Áp dụng
                                      </button>
                                    </div>
                                  )}
                                </td>
                                <td className="py-2.5 px-3">
                                  {isChoice ? (
                                    <div className="flex flex-wrap gap-1">
                                      {q.options.map((opt, oIdx) => {
                                        const selected = q.correctAnswerIndices.includes(oIdx);
                                        return (
                                          <button
                                            key={opt.id}
                                            type="button"
                                            disabled={q.excluded}
                                            onClick={() => {
                                              let nextIndices: number[];
                                              if (q.type === 'CHECKBOX') {
                                                nextIndices = selected
                                                  ? q.correctAnswerIndices.filter((i) => i !== oIdx)
                                                  : [...q.correctAnswerIndices, oIdx].sort((a, b) => a - b);
                                              } else {
                                                nextIndices = selected ? [] : [oIdx];
                                              }
                                              const nextTexts = nextIndices
                                                .map((i) => q.options[i]?.text)
                                                .filter((t): t is string => Boolean(t));
                                              handleUpdateQuestion(q.id, {
                                                correctAnswerIndices: nextIndices,
                                                correctAnswers: nextTexts,
                                                correctAnswer: nextTexts[0] || '',
                                                answerStatus: nextIndices.length > 0 ? 'verified' : 'missing',
                                                answerSource: nextIndices.length > 0 ? 'manual' : 'none',
                                                answerKeyLabel: nextIndices
                                                  .map((i) => q.options[i]?.label || OPTION_LABELS[i])
                                                  .join(', '),
                                                answerConfidence: nextIndices.length > 0 ? 100 : 0,
                                                notGraded: nextIndices.length > 0 ? false : q.notGraded,
                                                markedForReview: false,
                                              });
                                            }}
                                            className={`w-7 h-7 rounded-lg text-[11px] font-bold border transition-colors cursor-pointer ${
                                              selected
                                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                                : 'bg-white border-slate-300 text-[#172B3A] hover:border-[#0F766E]'
                                            }`}
                                          >
                                            {opt.label || OPTION_LABELS[oIdx]}
                                          </button>
                                        );
                                      })}
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-[#64748B]">
                                      {q.type === 'TEXT' ? 'Trả lời ngắn' : 'Tự luận'}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3">
                                  {q.excluded ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-200 text-slate-700">
                                      Đã loại
                                    </span>
                                  ) : q.notGraded ? (
                                    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold bg-slate-100 text-slate-600 border border-slate-300">
                                      Không tính điểm
                                    </span>
                                  ) : q.answerStatus === 'verified' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                      <CheckCircle2 className="h-3 w-3" />
                                      <span>Đã xác định ({labelSummary})</span>
                                    </span>
                                  ) : q.answerStatus === 'needs_review' ? (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-200">
                                      <AlertTriangle className="h-3 w-3" />
                                      <span>Cần kiểm tra</span>
                                    </span>
                                  ) : (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold bg-red-50 text-red-700 border border-red-200">
                                      <HelpCircle className="h-3 w-3" />
                                      <span>Chưa có ĐA</span>
                                    </span>
                                  )}
                                </td>
                                <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateQuestion(q.id, { notGraded: !q.notGraded })
                                    }
                                    className="text-[11px] font-semibold text-slate-600 hover:text-[#172B3A] underline cursor-pointer"
                                  >
                                    {q.notGraded ? 'Tính điểm' : 'Không tính điểm'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleUpdateQuestion(q.id, { excluded: !q.excluded })
                                    }
                                    className="text-[11px] font-semibold text-red-600 hover:underline cursor-pointer"
                                  >
                                    {q.excluded ? 'Khôi phục' : 'Loại'}
                                  </button>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Confirmation Checkbox Gate */}
            <div
              className={`rounded-2xl border p-4 sm:p-5 transition-colors ${
                answersConfirmed
                  ? 'bg-emerald-50 border-emerald-300'
                  : 'bg-[#F8FAFC] border-slate-300'
              }`}
            >
              <label className="flex items-start gap-3 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={answersConfirmed}
                  onChange={(e) => setAnswersConfirmed(e.target.checked)}
                  className="mt-0.5 h-5 w-5 rounded accent-[#0F766E] shrink-0"
                />
                <div className="text-xs sm:text-sm space-y-0.5">
                  <p className="font-bold text-[#172B3A]">
                    Tôi đã kiểm tra nội dung câu hỏi và xác nhận danh sách đáp án trước khi tạo Google Form
                  </p>
                  <p className="text-[#64748B]">
                    Hiện có <strong>{stats.verifiedCount}</strong> câu đã xác định,{' '}
                    <strong>{stats.needsReviewCount}</strong> câu cần kiểm tra,{' '}
                    <strong>{stats.missingCount}</strong> câu chưa có đáp án trong tổng{' '}
                    <strong>{stats.activeQuestions}</strong> câu sẽ xuất bản.
                  </p>
                </div>
              </label>
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setStage(3)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#172B3A] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Quay lại chỉnh sửa câu hỏi</span>
              </button>
              <button
                type="button"
                disabled={!answersConfirmed}
                onClick={() => setStage(5)}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 disabled:bg-slate-300 cursor-pointer"
              >
                <span>Tiếp tục: Thiết lập Google Form</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          </motion.div>
        )}

        {/* ======================== STAGE 5: CONFIGURE & CREATE GOOGLE FORM ======================== */}
        {stage === 5 && quizDoc && (
          <motion.div
            key="stage-5"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="space-y-5"
          >
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-[var(--shadow-card)] space-y-5">
              <h3 className="font-display font-bold text-base sm:text-lg text-[#172B3A]">
                Thiết lập thông số xuất bản Google Form
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-semibold text-[#64748B] block mb-1">
                    Tên biểu mẫu Google Form
                  </label>
                  <input
                    type="text"
                    value={config.formTitle}
                    onChange={(e) => setConfig((p) => ({ ...p, formTitle: e.target.value }))}
                    className="w-full min-h-[42px] px-3.5 py-2 border border-slate-200 rounded-xl text-sm font-semibold text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-[#64748B] block mb-1">
                    Ghi chú thời gian làm bài (tùy chọn)
                  </label>
                  <input
                    type="text"
                    value={config.timeLimitNote}
                    onChange={(e) => setConfig((p) => ({ ...p, timeLimitNote: e.target.value }))}
                    placeholder="VD: 15 phút"
                    className="w-full min-h-[42px] px-3.5 py-2 border border-slate-200 rounded-xl text-sm text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="text-xs font-semibold text-[#64748B] block mb-1">
                    Mô tả biểu mẫu
                  </label>
                  <textarea
                    rows={2}
                    value={config.formDescription}
                    onChange={(e) => setConfig((p) => ({ ...p, formDescription: e.target.value }))}
                    className="w-full px-3.5 py-2 border border-slate-200 rounded-xl text-sm text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:border-[#0F766E] focus:outline-none resize-y"
                  />
                </div>
              </div>

              {/* Output Mode for Multi-group documents */}
              {quizDoc.groups.length > 1 && (
                <div className="bg-[#F8FAFC] border border-slate-200 rounded-2xl p-4 space-y-2.5">
                  <span className="text-xs font-bold text-[#172B3A] block">
                    Cách tạo biểu mẫu cho {quizDoc.groups.length} nhóm câu hỏi
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, outputMode: 'single_with_sections' }))}
                      className={`p-3.5 rounded-xl border text-left text-xs cursor-pointer ${
                        config.outputMode === 'single_with_sections'
                          ? 'bg-[#F0FDFA] border-[#0F766E] ring-1 ring-[#0F766E]'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="font-bold text-[#172B3A] block">
                        Gộp thành 1 Google Form (có chia Phần / Section)
                      </span>
                      <span className="text-[#64748B] mt-0.5 block">
                        Mỗi nhóm câu hỏi sẽ trở thành một Section riêng biệt trong cùng một Form.
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfig((p) => ({ ...p, outputMode: 'separate_per_group' }))}
                      className={`p-3.5 rounded-xl border text-left text-xs cursor-pointer ${
                        config.outputMode === 'separate_per_group'
                          ? 'bg-[#F0FDFA] border-[#0F766E] ring-1 ring-[#0F766E]'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <span className="font-bold text-[#172B3A] block">
                        Tách riêng mỗi nhóm thành 1 Google Form
                      </span>
                      <span className="text-[#64748B] mt-0.5 block">
                        Rất phù hợp khi cần link riêng cho Đầu vào và Đầu ra.
                      </span>
                    </button>
                  </div>
                </div>
              )}

              {/* Quiz Scoring */}
              <div className="bg-[#F0FDFA] border border-[#CCFBF1] rounded-2xl p-4 space-y-3">
                <label className="flex items-center justify-between gap-3 cursor-pointer">
                  <div>
                    <span className="font-bold text-sm text-[#172B3A] block">
                      Bật chế độ Bài kiểm tra (Google Form Quiz)
                    </span>
                    <span className="text-xs text-[#64748B]">
                      Tự động chấm điểm dựa trên các đáp án đã xác nhận (Tổng điểm dự kiến:{' '}
                      <strong>{totalComputedPoints}</strong> điểm).
                    </span>
                  </div>
                  <input
                    type="checkbox"
                    checked={config.isQuizMode}
                    onChange={(e) => setConfig((p) => ({ ...p, isQuizMode: e.target.checked }))}
                    className="h-5 w-5 rounded accent-[#0F766E]"
                  />
                </label>

                {config.isQuizMode && (
                  <div className="space-y-3 pt-2 border-t border-[#CCFBF1]">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <select
                        value={config.quizScoreMode}
                        onChange={(e) =>
                          setConfig((p) => ({
                            ...p,
                            quizScoreMode: e.target.value as QuizFormCreationConfig['quizScoreMode'],
                          }))
                        }
                        className="min-h-[38px] px-3 py-1.5 border border-[#99F6E4] rounded-xl text-xs font-semibold bg-white text-[#172B3A]"
                      >
                        <option value="smart">Chia điểm thông minh (số tự nhiên)</option>
                        <option value="equal">Chia đều theo tổng điểm</option>
                        <option value="fixed">Điểm cố định mỗi câu</option>
                        <option value="manual">Giữ điểm từng câu đã chỉnh</option>
                      </select>

                      {config.quizScoreMode === 'fixed' && (
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={config.fixedPointsValue}
                          onChange={(e) =>
                            setConfig((p) => ({
                              ...p,
                              fixedPointsValue: Math.max(0, Math.round(Number(e.target.value) || 0)),
                            }))
                          }
                          className="min-h-[38px] px-3 py-1.5 border border-[#99F6E4] rounded-xl text-xs font-mono font-bold bg-white"
                          placeholder="Điểm / câu"
                        />
                      )}

                      {(config.quizScoreMode === 'equal' || config.quizScoreMode === 'smart') && (
                        <input
                          type="number"
                          min={1}
                          step="any"
                          value={config.totalQuizPoints}
                          onChange={(e) =>
                            setConfig((p) => ({
                              ...p,
                              totalQuizPoints: Number(e.target.value),
                            }))
                          }
                          className={`min-h-[38px] px-3 py-1.5 border rounded-xl text-xs font-mono font-bold bg-white ${
                            smartScoreAnalysis.hasError
                              ? 'border-red-400 text-red-700 focus:outline-red-500'
                              : 'border-[#99F6E4] text-[#172B3A]'
                          }`}
                          placeholder="Tổng điểm (số tự nhiên)"
                        />
                      )}

                      {config.quizScoreMode === 'smart' && (
                        <select
                          value={config.smartScoreStrategy || 'last'}
                          onChange={(e) =>
                            setConfig((p) => ({
                              ...p,
                              smartScoreStrategy: e.target.value as SmartScoreStrategy,
                            }))
                          }
                          className="min-h-[38px] px-3 py-1.5 border border-[#99F6E4] rounded-xl text-xs font-semibold bg-white text-[#172B3A]"
                        >
                          <option value="last">Cộng điểm dư vào các câu cuối</option>
                          <option value="first">Cộng điểm dư vào các câu đầu</option>
                          <option value="spread">Phân bố điểm dư xen kẽ đều</option>
                        </select>
                      )}
                    </div>

                    {/* Error state: impossible natural-number distribution (e.g., 10 points / 15 questions) */}
                    {(config.quizScoreMode === 'smart' || config.quizScoreMode === 'equal') &&
                      smartScoreAnalysis.hasError && (
                        <div className="rounded-xl bg-red-50 border border-red-200 p-3.5 text-xs text-red-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <AlertCircle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <p className="font-bold">Không thể phân phối điểm số tự nhiên</p>
                              <p className="leading-relaxed">{smartScoreAnalysis.errorMessage}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig((p) => ({
                                ...p,
                                quizScoreMode: 'smart',
                                totalQuizPoints: smartScoreAnalysis.suggestedTotal || 100,
                              }))
                            }
                            className="min-h-[34px] px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shrink-0 cursor-pointer"
                          >
                            Dùng ngưỡng {smartScoreAnalysis.suggestedTotal || 100} điểm
                          </button>
                        </div>
                      )}

                    {/* Warning when user picks 'equal' but total is not evenly divisible (e.g., 10 / 7) */}
                    {config.quizScoreMode === 'equal' &&
                      !smartScoreAnalysis.hasError &&
                      smartScoreAnalysis.overall &&
                      !smartScoreAnalysis.overall.isExactEqual && (
                        <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="flex items-start gap-2">
                            <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                            <div className="space-y-0.5">
                              <p className="font-bold">
                                {config.totalQuizPoints} chia {smartScoreAnalysis.overall.questionCount} câu bị lẻ số thập phân
                              </p>
                              <p>
                                Google Forms chỉ nhận điểm là số tự nhiên nên nếu chia đều sẽ bị làm tròn thành{' '}
                                <strong>{totalComputedPoints} điểm</strong>. Khuyến nghị chuyển sang{' '}
                                <strong>Chia điểm thông minh</strong> ({smartScoreAnalysis.overall.summaryText}).
                              </p>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setConfig((p) => ({ ...p, quizScoreMode: 'smart' }))}
                              className="min-h-[34px] px-3 py-1.5 rounded-lg bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold cursor-pointer"
                            >
                              Bật chia thông minh
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setConfig((p) => ({
                                  ...p,
                                  quizScoreMode: 'smart',
                                  totalQuizPoints: smartScoreAnalysis.suggestedTotal || 100,
                                }))
                              }
                              className="min-h-[34px] px-3 py-1.5 rounded-lg border border-amber-300 bg-white hover:bg-amber-100 text-amber-900 text-xs font-semibold cursor-pointer"
                            >
                              Đổi sang {smartScoreAnalysis.suggestedTotal || 100} điểm
                            </button>
                          </div>
                        </div>
                      )}

                    {/* Live Smart Breakdown Preview */}
                    {config.quizScoreMode === 'smart' &&
                      !smartScoreAnalysis.hasError &&
                      smartScoreAnalysis.overall && (
                        <div className="rounded-xl bg-white border border-[#CCFBF1] p-3.5 space-y-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-[#0F766E] font-bold">
                              <CheckCircle2 className="h-4 w-4 shrink-0" />
                              <span>
                                {config.outputMode === 'separate_per_group' && quizDoc.groups.length > 1
                                  ? `Phân phối thông minh theo từng biểu mẫu (mỗi form = ${config.totalQuizPoints} điểm)`
                                  : smartScoreAnalysis.overall.summaryText}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                updateQuizDocument((prev) => ({
                                  ...prev,
                                  questions: prev.questions.map((q) => ({
                                    ...q,
                                    points:
                                      q.excluded || q.notGraded
                                        ? 0
                                        : smartScoreAnalysis.pointsMap[q.id] ?? q.points,
                                  })),
                                }));
                                setConfig((p) => ({ ...p, quizScoreMode: 'manual' }));
                              }}
                              className="min-h-[30px] px-2.5 py-1 rounded-lg border border-[#99F6E4] bg-[#F0FDFA] hover:bg-[#CCFBF1] text-[#0F766E] text-[11px] font-semibold cursor-pointer"
                            >
                              Áp dụng để tự tinh chỉnh từng câu
                            </button>
                          </div>

                          {config.outputMode === 'separate_per_group' && quizDoc.groups.length > 1 ? (
                            <div className="space-y-1.5">
                              {quizDoc.groups.map((grp) => {
                                const grRes = smartScoreAnalysis.byGroup[grp.id];
                                if (!grRes) return null;
                                return (
                                  <div
                                    key={grp.id}
                                    className="text-[11px] text-[#475569] flex flex-wrap items-center justify-between gap-2 bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200"
                                  >
                                    <span className="font-semibold text-[#172B3A]">{grp.title}</span>
                                    <span className="font-mono text-[#0F766E]">{grRes.summaryText}</span>
                                  </div>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="flex flex-wrap gap-1.5 max-h-24 overflow-y-auto pt-0.5">
                              {quizDoc.questions
                                .filter((q) => !q.excluded && !q.notGraded)
                                .map((q, idx) => {
                                  const pt = smartScoreAnalysis.pointsMap[q.id] ?? 0;
                                  const isHigher = pt > (smartScoreAnalysis.overall?.basePoints ?? 0);
                                  return (
                                    <span
                                      key={q.id}
                                      className={`px-2 py-0.5 rounded-md font-mono text-[11px] font-semibold border ${
                                        isHigher
                                          ? 'bg-[#0F766E]/10 text-[#0F766E] border-[#99F6E4]'
                                          : 'bg-slate-50 text-[#475569] border-slate-200'
                                      }`}
                                    >
                                      C{idx + 1}: {pt}đ
                                    </span>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                )}
              </div>

              {/* Additional Toggles */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2.5 cursor-pointer bg-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={config.requireAllQuestions}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setConfig((p) => ({ ...p, requireAllQuestions: val }));
                      updateQuizDocument((prev) => ({
                        ...prev,
                        questions: prev.questions.map((q) => ({ ...q, required: val })),
                      }));
                    }}
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                  <span className="font-semibold text-[#172B3A]">Bắt buộc tất cả câu hỏi</span>
                </label>

                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2.5 cursor-pointer bg-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={config.shuffleOptions}
                    onChange={(e) => setConfig((p) => ({ ...p, shuffleOptions: e.target.checked }))}
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                  <span className="font-semibold text-[#172B3A]">Xáo trộn phương án (REST API)</span>
                </label>

                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2.5 cursor-pointer bg-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={config.shuffleQuestions}
                    onChange={(e) => setConfig((p) => ({ ...p, shuffleQuestions: e.target.checked }))}
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                  <span className="font-semibold text-[#172B3A]">Xáo trộn câu hỏi (Apps Script)</span>
                </label>

                <label className="p-3 rounded-xl border border-slate-200 flex items-center gap-2.5 cursor-pointer bg-[#F8FAFC]">
                  <input
                    type="checkbox"
                    checked={config.collectEmail}
                    onChange={(e) => setConfig((p) => ({ ...p, collectEmail: e.target.checked }))}
                    className="h-4 w-4 accent-[#0F766E]"
                  />
                  <span className="font-semibold text-[#172B3A]">Thu thập Email người làm</span>
                </label>
              </div>

              {/* Creation Channel & Google Sheets */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 pt-2 border-t border-slate-100">
                <div className="space-y-2">
                  <span className="text-xs font-bold text-[#172B3A] block">
                    Phương thức tạo Google Form
                  </span>
                  <div className="space-y-2">
                    <label
                      className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs cursor-pointer ${
                        config.useAppsScript && globalAppsScriptUrl
                          ? 'bg-[#F0FDFA] border-[#0F766E]'
                          : 'bg-white border-slate-200'
                      } ${!globalAppsScriptUrl ? 'opacity-60' : ''}`}
                    >
                      <input
                        type="radio"
                        checked={config.useAppsScript && Boolean(globalAppsScriptUrl)}
                        disabled={!globalAppsScriptUrl}
                        onChange={() => setConfig((p) => ({ ...p, useAppsScript: true }))}
                        className="mt-0.5 accent-[#0F766E]"
                      />
                      <div>
                        <span className="font-bold text-[#172B3A] block">
                          Qua Google Apps Script (Tự động liên kết Sheet)
                        </span>
                        <span className="text-[#64748B]">
                          {globalAppsScriptUrl
                            ? 'Hỗ trợ liên kết đích phản hồi sang Google Sheets và xáo trộn câu hỏi.'
                            : 'Chưa cấu hình URL Apps Script trong mục Cấu hình Apps Script.'}
                        </span>
                      </div>
                    </label>
                    <label
                      className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs cursor-pointer ${
                        !config.useAppsScript || !globalAppsScriptUrl
                          ? 'bg-[#F0FDFA] border-[#0F766E]'
                          : 'bg-white border-slate-200'
                      }`}
                    >
                      <input
                        type="radio"
                        checked={!config.useAppsScript || !globalAppsScriptUrl}
                        onChange={() => setConfig((p) => ({ ...p, useAppsScript: false }))}
                        className="mt-0.5 accent-[#0F766E]"
                      />
                      <div>
                        <span className="font-bold text-[#172B3A] block">
                          Qua Google Forms REST API trực tiếp
                        </span>
                        <span className="text-[#64748B]">
                          Nhanh, ổn định, hỗ trợ xáo trộn phương án và đối soát ngay sau khi tạo.
                        </span>
                      </div>
                    </label>
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-xs font-bold text-[#172B3A] block flex items-center gap-1.5">
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    <span>Liên kết Google Sheets lưu kết quả</span>
                  </span>
                  <select
                    value={config.sheetConnectionMode}
                    onChange={(e) =>
                      setConfig((p) => ({
                        ...p,
                        sheetConnectionMode: e.target.value as QuizFormCreationConfig['sheetConnectionMode'],
                      }))
                    }
                    className="w-full min-h-[40px] px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-semibold bg-[#F8FAFC] text-[#172B3A]"
                  >
                    <option value="create_new">Tạo mới tệp Google Sheet trong thư mục này</option>
                    <option value="link_existing">Liên kết tới Google Sheet có sẵn</option>
                    <option value="none">Không tạo / liên kết Sheet lúc này</option>
                  </select>

                  {config.sheetConnectionMode === 'link_existing' && (
                    <div className="space-y-1">
                      {isLoadingSheets ? (
                        <p className="text-xs text-[#64748B]">Đang tải danh sách Google Sheet...</p>
                      ) : folderSheets.length === 0 ? (
                        <p className="text-xs text-amber-700">
                          Chưa tìm thấy Google Sheet nào trong thư mục này.
                        </p>
                      ) : (
                        <select
                          value={config.selectedSheetId}
                          onChange={(e) =>
                            setConfig((p) => ({ ...p, selectedSheetId: e.target.value }))
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl text-xs bg-white"
                        >
                          {folderSheets.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {creationError && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3.5 text-xs sm:text-sm text-red-800 flex items-start gap-2">
                  <AlertCircle className="h-4.5 w-4.5 shrink-0 mt-0.5" />
                  <span>{creationError}</span>
                </div>
              )}
            </div>

            <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-[var(--shadow-card)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <button
                type="button"
                disabled={isCreating}
                onClick={() => setStage(4)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs sm:text-sm font-semibold text-[#172B3A] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" />
                <span>Quay lại xác nhận đáp án</span>
              </button>
              <button
                type="button"
                disabled={
                  isCreating ||
                  (config.isQuizMode &&
                    (config.quizScoreMode === 'smart' || config.quizScoreMode === 'equal') &&
                    smartScoreAnalysis.hasError)
                }
                onClick={handleCreateGoogleForms}
                className="min-h-[46px] px-7 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm disabled:bg-slate-300 disabled:cursor-not-allowed cursor-pointer"
              >
                {isCreating ? (
                  <>
                    <Loader2 className="h-4.5 w-4.5 animate-spin" />
                    <span>{creationProgressText || 'Đang tạo Google Form...'}</span>
                  </>
                ) : (
                  <>
                    <Play className="h-4 w-4" />
                    <span>
                      {config.outputMode === 'separate_per_group' && quizDoc.groups.length > 1
                        ? `Tạo ${quizDoc.groups.length} Google Form riêng biệt`
                        : 'Tạo Google Form ngay'}
                    </span>
                  </>
                )}
              </button>
            </div>
          </motion.div>
        )}

        {/* ======================== STAGE 6: COMPLETE & POST-VERIFICATION ======================== */}
        {stage === 6 && createdSummaries.length > 0 && (
          <motion.div
            key="stage-6"
            initial={{ opacity: 0, scale: 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            className="space-y-5"
          >
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 sm:p-6 flex items-start gap-3.5">
              <div className="p-2.5 bg-emerald-600 text-white rounded-xl shrink-0">
                <CheckCircle2 className="h-6 w-6" />
              </div>
              <div>
                <h3 className="font-display font-bold text-lg text-emerald-950">
                  Đã tạo thành công {createdSummaries.length} Google Form!
                </h3>
                <p className="text-xs sm:text-sm text-emerald-800 mt-1">
                  Biểu mẫu đã được lưu vào thư mục <strong>{folderName}</strong> và đối soát trực tiếp qua Google Forms API.
                </p>
              </div>
            </div>

            <div className="space-y-4">
              {createdSummaries.map((summary) => (
                <div
                  key={summary.formId}
                  className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-[var(--shadow-card)] space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="font-display font-bold text-base text-[#172B3A]">
                        {summary.title}
                      </h4>
                      <p className="text-xs text-[#64748B] mt-0.5">
                        {summary.questionCount} câu hỏi • Tổng {summary.totalPoints} điểm • Kênh:{' '}
                        {summary.method === 'apps_script' ? 'Apps Script' : 'Google Forms REST API'}
                      </p>
                    </div>
                    {summary.verification?.verified ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        <span>
                          Đã đối soát: {summary.verification.actualQuestionCount ?? summary.questionCount} câu trên Google Form
                          {summary.verification.actualIsQuiz ? ' (Quiz bật)' : ''}
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 border border-amber-200 text-amber-800 text-xs font-semibold">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        <span>{summary.verification?.warning || 'Chưa thể đối soát tự động'}</span>
                      </span>
                    )}
                  </div>

                  {/* Action Links */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    <div className="flex items-center gap-1.5">
                      <a
                        href={summary.formEditUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Mở trang chỉnh sửa</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopy(`edit_${summary.formId}`, summary.formEditUrl)}
                        className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 inline-flex items-center justify-center text-slate-600 cursor-pointer"
                        title="Sao chép link chỉnh sửa"
                      >
                        {copiedKey === `edit_${summary.formId}` ? (
                          <Check className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <a
                        href={summary.formResponseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#101B2D] hover:bg-[#172B3A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Link làm bài</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => handleCopy(`resp_${summary.formId}`, summary.formResponseUrl)}
                        className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 inline-flex items-center justify-center text-slate-600 cursor-pointer"
                        title="Sao chép link làm bài"
                      >
                        {copiedKey === `resp_${summary.formId}` ? (
                          <Check className="h-4 w-4 text-emerald-600" />
                        ) : (
                          <Copy className="h-4 w-4" />
                        )}
                      </button>
                    </div>

                    {summary.sheetUrl && (
                      <div className="flex items-center gap-1.5">
                        <a
                          href={summary.sheetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                          <span>Mở Google Sheet</span>
                        </a>
                        <button
                          type="button"
                          onClick={() => handleCopy(`sheet_${summary.formId}`, summary.sheetUrl!)}
                          className="w-10 h-10 rounded-xl border border-slate-200 hover:bg-slate-50 inline-flex items-center justify-center text-slate-600 cursor-pointer"
                          title="Sao chép link Google Sheet"
                        >
                          {copiedKey === `sheet_${summary.formId}` ? (
                            <Check className="h-4 w-4 text-emerald-600" />
                          ) : (
                            <Copy className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    )}
                  </div>

                  {summary.notes && summary.notes.length > 0 && (
                    <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-900 space-y-1">
                      {summary.notes.map((n, i) => (
                        <p key={i}>• {n}</p>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={handleResetAll}
                className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#0F766E] hover:bg-[#0D5E58] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                <span>Chuyển đổi tài liệu khác</span>
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default WordToFormCreator;
