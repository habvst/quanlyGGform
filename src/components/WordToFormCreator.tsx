/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef } from 'react';
import mammoth from 'mammoth';
import { motion, AnimatePresence } from 'motion/react';
import { getFolderContents } from '../lib/googleApi';
import { 
  UploadCloud, FileText, CheckCircle2, RefreshCw, 
  Settings, Loader2, Play, AlertCircle, Plus, Trash2, 
  Check, ArrowRight, Eye, Sparkles, FileSpreadsheet, ChevronRight, X
} from 'lucide-react';

interface ParsedQuestion {
  id: string;
  title: string;
  type: 'TEXT' | 'PARAGRAPH' | 'MULTIPLE_CHOICE' | 'CHECKBOX' | 'DROP_DOWN';
  options: string[];
  required: boolean;
  points?: number;
  correctAnswer?: string;
}

interface WordToFormCreatorProps {
  token: string;
  folderId: string;
  folderName: string;
  globalAppsScriptUrl: string;
  onSuccess: () => void;
}

function htmlToCleanLines(html: string): string {
  let processed = html;
  
  // Replace paragraph-closing / block-closing tags or opening block tags with a newline
  processed = processed.replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|dd|dt)>/gi, '\n');
  processed = processed.replace(/<(br|hr)\s*\/?>/gi, '\n');
  
  // Replace opening block tags with empty since they will end with a newline
  processed = processed.replace(/<(p|div|h1|h2|h3|h4|h5|h6|li|tr|dd|dt)[^>]*>/gi, '');
  
  // Remove other tags except bold, italic, underline
  processed = processed.replace(/<(?!\/?(?:strong|b|em|i)\b)[^>]+>/gi, '');
  
  // Decode HTML entities
  processed = processed
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
    
  return processed;
}

function checkAndCleanCorrectOption(optText: string): { isCorrect: boolean; cleaned: string } {
  let cleaned = optText.trim();
  let isCorrect = false;

  // 1. Double asterisks: **option**
  if (cleaned.startsWith('**') && cleaned.endsWith('**') && cleaned.length > 4) {
    isCorrect = true;
    cleaned = cleaned.slice(2, -2).trim();
  }
  // 2. Double underscores: __option__
  else if (cleaned.startsWith('__') && cleaned.endsWith('__') && cleaned.length > 4) {
    isCorrect = true;
    cleaned = cleaned.slice(2, -2).trim();
  }
  // 3. HTML bold: <b>option</b> or <strong>option</strong>
  else if (cleaned.toLowerCase().startsWith('<b>') && cleaned.toLowerCase().endsWith('</b>')) {
    isCorrect = true;
    cleaned = cleaned.slice(3, -4).trim();
  }
  else if (cleaned.toLowerCase().startsWith('<strong>') && cleaned.toLowerCase().endsWith('</strong>')) {
    isCorrect = true;
    cleaned = cleaned.slice(8, -9).trim();
  }
  // 4. Single asterisk wrapped: *option*
  else if (cleaned.startsWith('*') && cleaned.endsWith('*') && cleaned.length > 2) {
    isCorrect = true;
    cleaned = cleaned.slice(1, -1).trim();
  }
  // 5. Starts or ends with *
  else if (cleaned.startsWith('*') && cleaned.length > 1) {
    isCorrect = true;
    cleaned = cleaned.slice(1).trim();
  }
  else if (cleaned.endsWith('*') && cleaned.length > 1) {
    isCorrect = true;
    cleaned = cleaned.slice(0, -1).trim();
  }

  return { isCorrect, cleaned };
}

function parseChoiceLine(line: string): { isChoice: boolean; letter: string; optText: string; isCorrect: boolean } | null {
  const trimmed = line.trim();
  if (!trimmed) return null;

  let isCorrect = false;

  // Rule 1: check if original trimmed string has bold tags or markers
  if (
    trimmed.includes('**') || 
    trimmed.includes('__') || 
    /<\/?b>/i.test(trimmed) || 
    /<\/?strong>/i.test(trimmed)
  ) {
    isCorrect = true;
  }

  // Rule 2: check if it has single asterisks wrapping
  if (trimmed.startsWith('*') && trimmed.endsWith('*') && trimmed.length > 2) {
    isCorrect = true;
  }

  // Clean the text of standard wrappers
  let cleaned = trimmed
    .replace(/\*\*|__/g, '')
    .replace(/<\/?b>|<\/?strong>|<\/?em>|<\/?i>/gi, '')
    .trim();

  // Handle prefixed stars/bullets followed by a Choice, e.g. "* A. option" or "+ B. option"
  const starredChoiceLinePattern = /^\s*[\*\+•]\s*([A-Fa-f])\s*[\s\.:\)-]+\s*(.*)$/i;
  const starPrefixedMatch = cleaned.match(starredChoiceLinePattern);
  if (starPrefixedMatch) {
    isCorrect = true;
    cleaned = `${starPrefixedMatch[1]}. ${starPrefixedMatch[2]}`;
  }

  // If there are outer single asterisks/underscores wrapping, strip them and mark as correct
  if (cleaned.startsWith('*') && cleaned.endsWith('*') && cleaned.length > 2) {
    isCorrect = true;
    cleaned = cleaned.slice(1, -1).trim();
  }
  if (cleaned.startsWith('_') && cleaned.endsWith('_') && cleaned.length > 2) {
    isCorrect = true;
    cleaned = cleaned.slice(1, -1).trim();
  }

  // Match standard choice pattern (A. option, A) option, A Option)
  const choicePattern = /^\s*([A-Fa-f]|[o\-*+•])\s*[\s\.:\)-]+\s*(.*)$/;
  const match = cleaned.match(choicePattern);
  if (!match) return null;

  const letter = match[1];
  let optText = match[2].trim();

  const isBullet = /^[o\-*+•]$/.test(letter);

  if (!isBullet) {
    // Check if optText starts or ends with asterisk
    if (optText.startsWith('*') && optText.length > 1) {
      isCorrect = true;
      optText = optText.slice(1).trim();
    }
    if (optText.endsWith('*') && optText.length > 1) {
      isCorrect = true;
      optText = optText.slice(0, -1).trim();
    }
  }

  // General clean up
  optText = optText
    .replace(/\*\*|__/g, '')
    .replace(/<\/?b>|<\/?strong>|<\/?em>|<\/?i>/gi, '')
    .replace(/^\s*\*\s*|\s*\*\s*$/g, '')
    .trim();

  return {
    isChoice: true,
    letter,
    optText,
    isCorrect
  };
}

export function parseTextToQuestions(text: string): { title: string; description: string; questions: ParsedQuestion[] } {
  const lines = text.split('\n').map(line => line.trim()).filter(line => line.length > 0);
  const questions: ParsedQuestion[] = [];
  
  let currentWordTitle = '';
  let currentWordDesc = '';
  let currentQuestion: ParsedQuestion | null = null;
  
  const questionPattern = /^\s*(?:Câu|Question|\d+)\s*[\s\.:\)-]+\s*(.*)$/i;
  const inlineChoicePattern = /(?:^|\s+)([A-D])[\.\)]\s*([^\s][^A-D]*?)(?=(?:\s+[B-D][\.\)])|$)/gi;

  let startIndex = 0;
  if (lines.length > 0) {
    const cleanedFirst = lines[0].replace(/\*\*|__/g, '').replace(/<\/?b>|<\/?strong>/gi, '').trim();
    if (!questionPattern.test(cleanedFirst) && !parseChoiceLine(lines[0])) {
      currentWordTitle = cleanedFirst;
      startIndex = 1;
      
      if (lines.length > 1) {
        const cleanedSecond = lines[1].replace(/\*\*|__/g, '').replace(/<\/?b>|<\/?strong>/gi, '').trim();
        if (!questionPattern.test(cleanedSecond) && !parseChoiceLine(lines[1])) {
          currentWordDesc = cleanedSecond;
          startIndex = 2;
        }
      }
    }
  }

  for (let i = startIndex; i < lines.length; i++) {
    const line = lines[i];
    
    // Clean of markdown formatting to check if it matches a question pattern
    const cleanedLineForMatching = line
      .replace(/\*\*|__/g, '')
      .replace(/<\/?b>|<\/?strong>|<\/?em>|<\/?i>/gi, '')
      .trim();

    // Check if it's a new question
    const qMatch = cleanedLineForMatching.match(questionPattern);
    if (qMatch) {
      if (currentQuestion) {
        questions.push(currentQuestion);
      }
      
      const qText = qMatch[1].trim();
      currentQuestion = {
        id: 'q_' + Math.random().toString(36).substring(2, 11),
        title: qText,
        type: 'TEXT',
        options: [],
        required: true,
        correctAnswer: ''
      };
      
      // Check for inline choices on the cleaned line
      const inlineMatches = [...cleanedLineForMatching.matchAll(inlineChoicePattern)];
      if (inlineMatches.length > 1) {
        currentQuestion.type = 'MULTIPLE_CHOICE';
        inlineMatches.forEach(m => {
          const optValue = m[2].trim();
          if (optValue) {
            const { isCorrect, cleaned } = checkAndCleanCorrectOption(optValue);
            if (!currentQuestion!.options.includes(cleaned)) {
              currentQuestion!.options.push(cleaned);
            }
            if (isCorrect) {
              currentQuestion!.correctAnswer = cleaned;
            }
          }
        });
      }
      continue;
    }
    
    // Check if it's a choice option (A. B. C. ...)
    const parsedChoice = parseChoiceLine(line);
    if (parsedChoice && currentQuestion) {
      const { optText, isCorrect } = parsedChoice;
      
      if (currentQuestion.type === 'TEXT') {
        currentQuestion.type = 'MULTIPLE_CHOICE';
      }
      
      if (optText) {
        if (!currentQuestion.options.includes(optText)) {
          currentQuestion.options.push(optText);
        }
        if (isCorrect) {
          currentQuestion.correctAnswer = optText;
        }
      }
      continue;
    }

    // Check for inline choices on a standalone line
    if (currentQuestion) {
      const inlineMatches = [...cleanedLineForMatching.matchAll(inlineChoicePattern)];
      if (inlineMatches.length > 1) {
        currentQuestion.type = 'MULTIPLE_CHOICE';
        inlineMatches.forEach(m => {
          const optValue = m[2].trim();
          if (optValue) {
            const { isCorrect, cleaned } = checkAndCleanCorrectOption(optValue);
            if (!currentQuestion!.options.includes(cleaned)) {
              currentQuestion!.options.push(cleaned);
            }
            if (isCorrect) {
              currentQuestion!.correctAnswer = cleaned;
            }
          }
        });
        continue;
      }
    }

    // Otherwise append to current question text
    if (currentQuestion) {
      currentQuestion.title += ' ' + cleanedLineForMatching;
    } else {
      if (!currentWordTitle) {
        currentWordTitle = cleanedLineForMatching;
      } else {
        currentWordDesc += (currentWordDesc ? ' ' : '') + cleanedLineForMatching;
      }
    }
  }
  
  if (currentQuestion) {
    questions.push(currentQuestion);
  }
  
  questions.forEach(q => {
    q.title = q.title.replace(/\s+/g, ' ').trim();
  });

  return {
    title: currentWordTitle.trim() || 'Biểu mẫu tự động mới',
    description: currentWordDesc.trim() || 'Được tạo tự động bằng Trình thông minh nhân bản Word.',
    questions
  };
}

function matchCorrectAnswerToOptions(correctAnswer: string, options: string[]): string {
  if (!correctAnswer || !options || options.length === 0) return '';
  
  const cleanAns = correctAnswer.trim().toLowerCase();
  
  // 1. Exact match or lowercased exact match
  const exactMatch = options.find(opt => opt.trim() === correctAnswer.trim());
  if (exactMatch) return exactMatch;
  
  const cleanOptions = options.map(opt => opt.trim().toLowerCase());
  const lowerExactIndex = cleanOptions.indexOf(cleanAns);
  if (lowerExactIndex !== -1) return options[lowerExactIndex];

  // 2. Index match (e.g. correctAnswer is "A", "B", "C", "D" or "A.", "b)", etc.)
  const singleLetterMatch = cleanAns.match(/^\s*([a-f])[\s\.:\)-]*$/i);
  if (singleLetterMatch) {
    const letter = singleLetterMatch[1];
    const index = letter.charCodeAt(0) - 97; // 'a' code stands for 97
    if (index >= 0 && index < options.length) {
      return options[index];
    }
  }

  // 3. Prefix stripping match: strip A., B), etc. from both correct answer and options
  const stripPrefix = (str: string) => {
    return str
      .replace(/^\s*([a-f]|[0-9]+)\s*[\s\.:\)-]+\s*/i, '') // strip "A. ", "1) "
      .replace(/^\s*[\*\+•\-]\s*/, '') // strip bullet styles
      .trim()
      .toLowerCase();
  };

  const cleanAnsStripped = stripPrefix(correctAnswer);
  
  for (let i = 0; i < options.length; i++) {
    const optStripped = stripPrefix(options[i]);
    if (optStripped === cleanAnsStripped && optStripped.length > 0) {
      return options[i];
    }
  }

  // 4. Content subset matching: if option contains correct answer or correct answer contains option
  if (cleanAnsStripped.length >= 2) {
    for (let i = 0; i < options.length; i++) {
      const optStripped = stripPrefix(options[i]);
      if (optStripped.includes(cleanAnsStripped) || cleanAnsStripped.includes(optStripped)) {
        return options[i];
      }
    }
  }

  // Return original as last resort
  return correctAnswer;
}

export default function WordToFormCreator({
  token,
  folderId,
  folderName,
  globalAppsScriptUrl,
  onSuccess
}: WordToFormCreatorProps) {
  const [sourceType, setSourceType] = useState<'upload' | 'paste'>('upload');
  const [inputText, setInputText] = useState('');
  const [isParsing, setIsParsing] = useState(false);
  const [parsedTitle, setParsedTitle] = useState('');
  const [parsedDesc, setParsedDesc] = useState('');
  const [questions, setQuestions] = useState<ParsedQuestion[]>([]);
  const [hasParsed, setHasParsed] = useState(false);
  
  const [isCreating, setIsCreating] = useState(false);
  const [creationStage, setCreationStage] = useState<string>('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [useAppsScript, setUseAppsScript] = useState(true);
  const [linkSpreadsheet, setLinkSpreadsheet] = useState(true);

  // Advanced AI and Score configurations
  const [parserType, setParserType] = useState<'ai' | 'traditional'>('ai');
  const [isQuizMode, setIsQuizMode] = useState(false);
  const [quizScoreMode, setQuizScoreMode] = useState<'equal' | 'fixed' | 'manual'>('manual');
  const [totalQuizPoints, setTotalQuizPoints] = useState<number>(10);
  const [fixedPointsValue, setFixedPointsValue] = useState<number>(2);

  // States for existing sheet scanning
  const [existingSheets, setExistingSheets] = useState<{ id: string; name: string }[]>([]);
  const [isLoadingSheets, setIsLoadingSheets] = useState(false);
  const [sheetConnectionMode, setSheetConnectionMode] = useState<'create_new' | 'link_existing'>('create_new');
  const [selectedSheetId, setSelectedSheetId] = useState<string>('');

  // Scan Google sheets when hasParsed becomes true
  React.useEffect(() => {
    if (hasParsed && token && folderId) {
      const loadSheets = async () => {
        setIsLoadingSheets(true);
        try {
          const { sheets } = await getFolderContents(token, folderId);
          setExistingSheets(sheets);
          if (sheets.length === 1) {
            setSheetConnectionMode('link_existing');
            setSelectedSheetId(sheets[0].id);
          } else {
            setSheetConnectionMode('create_new');
            setSelectedSheetId('');
          }
        } catch (err) {
          console.error("Lỗi khi tải trang tính có sẵn trong thư mục:", err);
        } finally {
          setIsLoadingSheets(false);
        }
      };
      loadSheets();
    }
  }, [hasParsed, token, folderId]);
  
  // Success states
  const [creationResult, setCreationResult] = useState<{
    formId: string;
    sheetId?: string;
    formEditUrl?: string;
    formResponseUrl?: string;
    sheetUrl?: string;
    wasFallback?: boolean;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  // Call server-side Gemini 3.5 Flash parser API
  const handleAiParse = async (rawText: string) => {
    try {
      const response = await fetch('/api/gemini/parse-form', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: rawText })
      });
      if (!response.ok) {
        throw new Error('Không phản hồi từ máy chủ AI');
      }
      const data = await response.json();
      setParsedTitle(data.title || 'Biểu mẫu tự động mới');
      setParsedDesc(data.description || 'Được bóc tách tự động bởi thông minh nhân tạo AI');
      
      const parsedQuestions: ParsedQuestion[] = (data.questions || []).map((q: any) => {
        const cleanedOpts = q.options || [];
        return {
          id: q.id || 'q_' + Math.random().toString(36).substring(2, 11),
          title: q.title || 'Câu hỏi thô',
          type: q.type || 'TEXT',
          options: cleanedOpts,
          required: q.required !== undefined ? q.required : true,
          points: q.points !== undefined ? Number(q.points) : 1,
          correctAnswer: q.correctAnswer ? matchCorrectAnswerToOptions(q.correctAnswer, cleanedOpts) : ''
        };
      });
      setQuestions(parsedQuestions);

      // Auto trigger Quiz Mode if of any parsed questions contain pre-filled points/answers
      const hasPreScore = parsedQuestions.some(q => (q.points && q.points > 1) || q.correctAnswer);
      if (hasPreScore) {
        setIsQuizMode(true);
      }
      setHasParsed(true);
    } catch (err: any) {
      console.warn("Lỗi phân tách bằng AI, chuyển sang giải mã Heuristic gốc:", err);
      // fallback
      const parsed = parseTextToQuestions(rawText);
      setParsedTitle(parsed.title);
      setParsedDesc(parsed.description);
      
      const mappedQuestions = parsed.questions.map(q => ({
        ...q,
        points: 1,
        correctAnswer: q.correctAnswer ? matchCorrectAnswerToOptions(q.correctAnswer, q.options) : ''
      }));
      setQuestions(mappedQuestions);
      
      const hasPreScore = mappedQuestions.some(q => q.correctAnswer);
      if (hasPreScore) {
        setIsQuizMode(true);
      }
      setHasParsed(true);
    }
  };

  // Convert points reactive configuration
  const getQuestionPoints = (q: ParsedQuestion): number => {
    if (!isQuizMode) return 0;
    if (quizScoreMode === 'fixed') return fixedPointsValue;
    if (quizScoreMode === 'equal') {
      if (questions.length === 0) return 0;
      return parseFloat((totalQuizPoints / questions.length).toFixed(1));
    }
    return q.points !== undefined ? q.points : 1; // manual
  };

  // File Upload Handling
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await processDocxFile(file);
  };

  const processDocxFile = async (file: File) => {
    setErrorMsg(null);
    setIsParsing(true);
    try {
      const arrayBuffer = await file.arrayBuffer();
      let result;
      let text = '';
      try {
        result = await mammoth.convertToHtml({ arrayBuffer });
        const html = result.value;
        text = htmlToCleanLines(html);
      } catch (e) {
        console.warn("Lỗi convertToHtml, fallback to extractRawText:", e);
        result = await mammoth.extractRawText({ arrayBuffer });
        text = result.value;
      }
      
      if (parserType === 'ai') {
        await handleAiParse(text);
      } else {
        const parsed = parseTextToQuestions(text);
        setParsedTitle(parsed.title);
        setParsedDesc(parsed.description);
        
        const mappedQuestions = parsed.questions.map(q => ({
          ...q,
          points: 1,
          correctAnswer: q.correctAnswer ? matchCorrectAnswerToOptions(q.correctAnswer, q.options) : ''
        }));
        setQuestions(mappedQuestions);
        
        const hasPreScore = mappedQuestions.some(q => q.correctAnswer);
        if (hasPreScore) {
          setIsQuizMode(true);
        }
        setHasParsed(true);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Không thể đọc hoặc phân tách tệp tin Word. Hãy kiểm tra định dạng .docx của bạn.');
    } finally {
      setIsParsing(false);
    }
  };

  // Drag and Drop
  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'dragenter' || e.type === 'dragover') {
      setDragActive(true);
    } else if (e.type === 'dragleave') {
      setDragActive(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      const file = e.dataTransfer.files[0];
      if (file.name.endsWith('.docx')) {
        setErrorMsg(null);
        await processDocxFile(file);
      } else {
        setErrorMsg('Vui lòng kéo thả tệp .docx (Word) hợp lệ.');
      }
    }
  };

  // Text paste parsing
  const handleParsePaste = async () => {
    if (!inputText.trim()) {
      setErrorMsg('Vui lòng dán văn bản khảo sát trước.');
      return;
    }
    setErrorMsg(null);
    setIsParsing(true);
    try {
      if (parserType === 'ai') {
        await handleAiParse(inputText);
      } else {
        const parsed = parseTextToQuestions(inputText);
        setParsedTitle(parsed.title);
        setParsedDesc(parsed.description);
        
        const mappedQuestions = parsed.questions.map(q => ({
          ...q,
          points: 1,
          correctAnswer: q.correctAnswer ? matchCorrectAnswerToOptions(q.correctAnswer, q.options) : ''
        }));
        setQuestions(mappedQuestions);
        
        const hasPreScore = mappedQuestions.some(q => q.correctAnswer);
        if (hasPreScore) {
          setIsQuizMode(true);
        }
        setHasParsed(true);
      }
    } catch (err) {
      console.error(err);
      setErrorMsg('Lỗi phân tích văn bản thô.');
    } finally {
      setIsParsing(false);
    }
  };

  // Form Editing Utilities
  const handleUpdateQuestionTitle = (id: string, newTitle: string) => {
    setQuestions(prev => prev.map(q => q.id === id ? { ...q, title: newTitle } : q));
  };

  const handleUpdateQuestionType = (id: string, type: ParsedQuestion['type']) => {
    setQuestions(prev => prev.map(q => q.id === id ? { 
      ...q, 
      type, 
      options: ['MULTIPLE_CHOICE', 'CHECKBOX', 'DROP_DOWN'].includes(type) && q.options.length === 0 
        ? ['Lựa chọn 1', 'Lựa chọn 2'] 
        : q.options 
    } : q));
  };

  const handleAddOption = (qId: string) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === qId) {
        return {
          ...q,
          options: [...q.options, `Lựa chọn ${q.options.length + 1}`]
        };
      }
      return q;
    }));
  };

  const handleEditOption = (qId: string, optIndex: number, newValue: string) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === qId) {
        const newOpts = [...q.options];
        newOpts[optIndex] = newValue;
        return { ...q, options: newOpts };
      }
      return q;
    }));
  };

  const handleRemoveOption = (qId: string, optIndex: number) => {
    setQuestions(prev => prev.map(q => {
      if (q.id === qId) {
        const newOpts = q.options.filter((_, idx) => idx !== optIndex);
        return { ...q, options: newOpts };
      }
      return q;
    }));
  };

  const handleToggleRequired = (id: string) => {
    setQuestions(prev => prev.map(q => q.id === id ? { ...q, required: !q.required } : q));
  };

  const handleUpdatePoints = (id: string, points: number) => {
    setQuestions(prev => prev.map(q => q.id === id ? { ...q, points: Math.max(0, points) } : q));
  };

  const handleUpdateCorrectAnswer = (id: string, correctAnswer: string) => {
    setQuestions(prev => prev.map(q => q.id === id ? { ...q, correctAnswer } : q));
  };

  const handleDeleteQuestion = (id: string) => {
    setQuestions(prev => prev.filter(q => q.id !== id));
  };

  const handleAddBlankQuestion = () => {
    const blank: ParsedQuestion = {
      id: 'q_' + Math.random().toString(36).substring(2, 11),
      title: 'Câu hỏi mới',
      type: 'TEXT',
      options: [],
      required: true,
      points: 1,
      correctAnswer: ''
    };
    setQuestions([...questions, blank]);
  };

  // Submit flow (either Apps Script or pure Google REST API)
  const handleCreateAutomationFiles = async () => {
    if (!token) {
      setErrorMsg('Phiên đăng nhập Google chưa sẵn sàng. Vui lòng đăng nhập lại.');
      return;
    }
    if (!parsedTitle.trim()) {
      setErrorMsg('Vui lòng nhập tiêu đề cho Biểu mẫu!');
      return;
    }

    setErrorMsg(null);
    setIsCreating(true);
    setCreationStage('Khởi động thiết lập tạo tệp...');

    // Compute actual quiz points allocation on the fly
    const finalSubmissionQuestions = questions.map(q => {
      const computedPoints = isQuizMode ? getQuestionPoints(q) : undefined;
      return {
        ...q,
        points: computedPoints !== undefined && computedPoints > 0 ? Math.max(1, Math.round(computedPoints)) : undefined,
        correctAnswer: isQuizMode ? q.correctAnswer : undefined
      };
    });

    let appsScriptSuccessful = false;

    try {
      // 1. Check if Apps Script is configured and should be used
      if (useAppsScript && globalAppsScriptUrl) {
        setCreationStage('Đang khởi tạo nhanh qua Apps Script...');
        try {
          const res = await fetch('/api/apps-script-proxy', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              url: globalAppsScriptUrl,
              payload: {
                action: 'create_linked_docx_form',
                folderId: folderId,
                title: parsedTitle,
                description: parsedDesc,
                questions: finalSubmissionQuestions,
                sheetId: sheetConnectionMode === 'link_existing' ? selectedSheetId : undefined
              }
            })
          });

          if (!res.ok) {
            const errBody = await res.json().catch(() => ({}));
            throw new Error(errBody.error || `Apps Script returned error code: ${res.status}`);
          }

          const data = await res.json();
          if (data.status === 'success') {
            setCreationResult({
              formId: data.formId,
              sheetId: data.sheetId,
              formEditUrl: `https://docs.google.com/forms/d/${data.formId}/edit`,
              formResponseUrl: data.responderUri || `https://docs.google.com/forms/d/${data.formId}/viewform`,
              sheetUrl: data.sheetId ? `https://docs.google.com/spreadsheets/d/${data.sheetId}/edit` : undefined,
              wasFallback: false
            });
            appsScriptSuccessful = true;
          } else {
            throw new Error(data.error || 'Lỗi Apps Script cục bộ');
          }
        } catch (scriptErr: any) {
          console.warn("Apps Script Error, auto falling back to Google REST standard flow:", scriptErr);
          setCreationStage('Đang chuyển hướng sang phương thức dự phòng Google REST API tốt nhất...');
          await new Promise(resolve => setTimeout(resolve, 800)); // Smooth transit wait to let user read
        }
      }

      if (!appsScriptSuccessful) {
        // 2. FALLBACK FLOW: Pure client-side Google REST APIs
        setCreationStage('Liên kết mô-đun Google Forms API trực tiếp...');
        const { createFormREST, addQuestionsREST, createSpreadsheetREST, moveFileToFolder, ensureFormPublished } = await import('../lib/googleApi');
        
        // Step A: Create Form
        setCreationStage('Thiết lập biểu mẫu Google Form mới...');
        const formInfo = await createFormREST(token, parsedTitle);
        
        // Step B: Set Questions
        setCreationStage(`Đang đồng bộ cấu trúc ${finalSubmissionQuestions.length} câu hỏi...`);
        await addQuestionsREST(token, formInfo.formId, finalSubmissionQuestions, parsedDesc);

        // Step B2: Ensure form is published for responders
        await ensureFormPublished(token, formInfo.formId);
        
        // Step C: Move Form to selected Drive folder
        setCreationStage('Di chuyển biểu mẫu vào Thư mục lưu trữ...');
        await moveFileToFolder(token, formInfo.formId, folderId);

        let sheetId: string | undefined = undefined;
        let sheetUrl: string | undefined = undefined;

        // Step D: Extract Spreadsheet matching responses
        if (sheetConnectionMode === 'link_existing' && selectedSheetId) {
          setCreationStage('Đang ghép nối với Google Sheet sẵn có...');
          sheetId = selectedSheetId;
          sheetUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
        } else if (linkSpreadsheet) {
          setCreationStage('Đang tạo mới và đồng bộ Google Sheets đối sánh ứng viên...');
          const ssTitle = parsedTitle + ' (Responses)';
          sheetId = await createSpreadsheetREST(token, ssTitle, folderId);
          sheetUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/edit`;
        }

        setCreationStage('Không gian khởi tạo liên kết hoàn thành!');
        setCreationResult({
          formId: formInfo.formId,
          sheetId,
          formEditUrl: `https://docs.google.com/forms/d/${formInfo.formId}/edit`,
          formResponseUrl: formInfo.responderUri,
          sheetUrl,
          wasFallback: true
        });
      }

    } catch (err: any) {
      console.error(err);
      setErrorMsg(`Gặp lỗi khi tạo tự động: ${err.message || err}. Vui lòng thử lại hoặc kiểm tra quyền tài khoản.`);
    } finally {
      setIsCreating(false);
    }
  };

  const handleReset = () => {
    setQuestions([]);
    setParsedTitle('');
    setParsedDesc('');
    setHasParsed(false);
    setInputText('');
    setCreationResult(null);
    setErrorMsg(null);
  };

  return (
    <div className="space-y-6 text-left">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-[var(--shadow-card)]">
        <div className="flex items-start gap-3.5">
          <div className="p-2.5 bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1] rounded-xl shrink-0">
            <FileText className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-bold text-lg sm:text-xl text-[#172B3A]">
              Tạo Google Form &amp; Sheets tự động từ Word
            </h2>
            <p className="text-[#64748B] text-xs sm:text-sm max-w-3xl mt-1 leading-relaxed">
              Tải lên tệp Word (.docx) hoặc dán văn bản câu hỏi để hệ thống AI bóc tách cấu trúc, tự động tạo Google Form và bảng tính Google Sheets liên kết ngay trong thư mục{' '}
              <span className="font-semibold text-[#0F766E] bg-[#F0FDFA] px-2 py-0.5 rounded-md border border-[#CCFBF1]">
                {folderName}
              </span>
              .
            </p>
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 flex items-start justify-between gap-3 text-xs sm:text-sm text-red-700">
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-4.5 w-4.5 text-red-600 shrink-0 mt-0.5" />
            <span className="font-medium leading-relaxed">{errorMsg}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorMsg(null)}
            className="text-red-600 hover:text-red-800 font-semibold shrink-0 cursor-pointer"
          >
            Đóng
          </button>
        </div>
      )}

      <AnimatePresence mode="wait">
        {!hasParsed ? (
          /* SECTION 1: UPLOAD & PASTE SOURCE */
          <motion.div
            key="source-input"
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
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
                <span>Tải lên File Word (.docx)</span>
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
                <span>Dán văn bản thô</span>
              </button>
            </div>

            <div className="p-4 sm:p-6 md:p-8 space-y-6">
              {/* Parser Selector */}
              <div className="bg-[#F8FAFC] border border-slate-200 p-4 rounded-2xl text-left">
                <span className="text-xs font-bold text-[#172B3A] block mb-3">
                  Chọn phương thức bóc tách câu hỏi
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setParserType('ai')}
                    className={`p-3.5 sm:p-4 rounded-xl border text-left transition-colors flex items-start gap-3 cursor-pointer ${
                      parserType === 'ai'
                        ? 'bg-[#F0FDFA] border-[#0F766E] text-[#172B3A] ring-1 ring-[#0F766E]'
                        : 'bg-white border-slate-200 text-[#64748B] hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        parserType === 'ai' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        Phân tích bằng AI (Khuyên dùng)
                      </span>
                      <span className="text-xs text-[#64748B] leading-relaxed block mt-0.5">
                        Tự động nhận diện dạng câu hỏi, lựa chọn và đáp án chuẩn xác
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setParserType('traditional')}
                    className={`p-3.5 sm:p-4 rounded-xl border text-left transition-colors flex items-start gap-3 cursor-pointer ${
                      parserType === 'traditional'
                        ? 'bg-[#F0FDFA] border-[#0F766E] text-[#172B3A] ring-1 ring-[#0F766E]'
                        : 'bg-white border-slate-200 text-[#64748B] hover:border-slate-300'
                    }`}
                  >
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        parserType === 'traditional' ? 'bg-[#0F766E] text-white' : 'bg-slate-100 text-[#64748B]'
                      }`}
                    >
                      <Settings className="h-4 w-4" />
                    </div>
                    <div>
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        Giải mã Heuristics truyền thống
                      </span>
                      <span className="text-xs text-[#64748B] leading-relaxed block mt-0.5">
                        Bóc tách trực tiếp dựa trên ký hiệu đánh số Câu, A/B/C/D đầu dòng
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
                    accept=".docx"
                    className="hidden"
                  />

                  {isParsing ? (
                    <div className="space-y-3">
                      <RefreshCw className="h-10 w-10 text-[#0F766E] animate-spin mx-auto" />
                      <p className="font-semibold text-[#172B3A] text-sm">
                        Đang giải nén và phân tách tệp .docx...
                      </p>
                      <p className="text-[#64748B] text-xs">Vui lòng chờ trong giây lát</p>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-3.5 bg-[#F0FDFA] rounded-2xl text-[#0F766E] w-fit mx-auto border border-[#CCFBF1]">
                        <UploadCloud className="h-8 w-8" />
                      </div>
                      <div>
                        <p className="font-semibold text-[#172B3A] text-sm">
                          Kéo và thả tệp Word (.docx) vào đây
                        </p>
                        <p className="text-[#64748B] text-xs mt-1">
                          Hoặc nhấn để chọn tệp từ máy tính / điện thoại của bạn
                        </p>
                      </div>
                      <span className="inline-flex py-1 px-3 rounded-lg text-xs font-medium bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1]">
                        Hỗ trợ định dạng Microsoft Word .docx
                      </span>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-4">
                  <label className="text-xs font-semibold text-[#172B3A] block">
                    Nhập hoặc dán nội dung câu hỏi theo cấu trúc:
                  </label>
                  <textarea
                    value={inputText}
                    onChange={(e) => setInputText(e.target.value)}
                    placeholder={`Ví dụ cấu trúc:\nTiêu đề: Khảo sát đánh giá quy trình điều dưỡng\nMô tả: Dành cho nhân viên khoa lâm sàng\n\nCâu 1: Vị trí công tác hiện tại của bạn?\nA. Điều dưỡng viên\nB. Bác sĩ điều trị\nC. Kỹ thuật viên\n\nCâu 2: Đề xuất cải tiến quy trình...`}
                    rows={10}
                    className="w-full p-4 border border-slate-200 rounded-xl font-mono text-xs sm:text-sm text-[#172B3A] focus:outline-none focus:border-[#0F766E] bg-[#F8FAFC] focus:bg-white transition-colors resize-y"
                  />
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleParsePaste}
                      disabled={isParsing}
                      className="min-h-[44px] w-full sm:w-auto px-6 py-2.5 bg-[#0F766E] hover:bg-[#0D5E58] text-white rounded-xl text-xs sm:text-sm font-semibold shadow-sm transition-colors flex items-center justify-center gap-2 disabled:bg-slate-300 cursor-pointer"
                    >
                      {isParsing ? (
                        <>
                          <Loader2 className="h-4 w-4 animate-spin" />
                          <span>Đang phân tích...</span>
                        </>
                      ) : (
                        <>
                          <Sparkles className="h-4 w-4" />
                          <span>Phân tách câu hỏi</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        ) : !creationResult ? (
          /* SECTION 2: INTERACTIVE PARSED QUESTION EDITOR */
          <motion.div
            key="parsed-editor"
            initial={{ opacity: 0, scale: 0.99 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.99 }}
            className="space-y-6"
          >
            {/* Header controls metadata */}
            <div className="bg-white rounded-2xl border border-slate-200 p-4 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-2 pb-3 border-b border-slate-100">
                <span className="text-xs font-bold text-[#172B3A]">Thông tin chung của Biểu mẫu</span>
                <button
                  type="button"
                  onClick={handleReset}
                  className="min-h-[36px] text-xs font-semibold text-red-600 hover:bg-red-50 px-3 py-1.5 rounded-lg transition-colors cursor-pointer"
                >
                  Chọn lại nguồn khác
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64748B] block">
                    Tiêu đề Biểu mẫu (Forms)
                  </label>
                  <input
                    type="text"
                    value={parsedTitle}
                    onChange={(e) => setParsedTitle(e.target.value)}
                    placeholder="Nhập tiêu đề biểu mẫu"
                    className="w-full min-h-[42px] px-3.5 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-semibold text-[#64748B] block">Mô tả chi tiết</label>
                  <input
                    type="text"
                    value={parsedDesc}
                    onChange={(e) => setParsedDesc(e.target.value)}
                    placeholder="Nhập mô tả biểu mẫu ngắn"
                    className="w-full min-h-[42px] px-3.5 py-2 border border-slate-200 rounded-xl text-xs sm:text-sm font-medium text-[#172B3A] bg-[#F8FAFC] focus:bg-white focus:outline-none focus:border-[#0F766E]"
                  />
                </div>
              </div>
            </div>

            {/* Quiz scoring configuration card */}
            <div className="bg-[#F0FDFA] border border-[#CCFBF1] rounded-2xl p-4 sm:p-6 shadow-[var(--shadow-card)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="p-2 bg-[#0F766E] text-white rounded-xl shrink-0">
                    <CheckCircle2 className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <h3 className="font-display font-bold text-sm text-[#172B3A]">
                      Chế độ Bài kiểm tra / Tính điểm (Quiz Mode)
                    </h3>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      Bật chế độ tự động chấm điểm và gán đáp án đúng cho từng câu hỏi.
                    </p>
                  </div>
                </div>
                <label className="relative inline-flex items-center cursor-pointer select-none shrink-0">
                  <input
                    type="checkbox"
                    checked={isQuizMode}
                    onChange={(e) => setIsQuizMode(e.target.checked)}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-300 rounded-full peer peer-focus:ring-2 peer-focus:ring-[#14B8A6]/30 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-[#0F766E]" />
                </label>
              </div>

              {isQuizMode && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  className="pt-3 border-t border-[#CCFBF1] grid grid-cols-1 md:grid-cols-2 gap-4 text-xs"
                >
                  <div className="space-y-1.5 text-left">
                    <label className="text-xs font-semibold text-[#172B3A] block">
                      Cách phân bổ điểm số:
                    </label>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => setQuizScoreMode('manual')}
                        className={`min-h-[38px] py-2 px-2.5 rounded-xl border font-semibold text-center transition-colors cursor-pointer ${
                          quizScoreMode === 'manual'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white border-slate-200 text-[#64748B] hover:text-[#172B3A]'
                        }`}
                      >
                        Thủ công
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizScoreMode('fixed')}
                        className={`min-h-[38px] py-2 px-2.5 rounded-xl border font-semibold text-center transition-colors cursor-pointer ${
                          quizScoreMode === 'fixed'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white border-slate-200 text-[#64748B] hover:text-[#172B3A]'
                        }`}
                      >
                        Đồng đều
                      </button>
                      <button
                        type="button"
                        onClick={() => setQuizScoreMode('equal')}
                        className={`min-h-[38px] py-2 px-2.5 rounded-xl border font-semibold text-center transition-colors cursor-pointer ${
                          quizScoreMode === 'equal'
                            ? 'bg-[#0F766E] text-white border-[#0F766E]'
                            : 'bg-white border-slate-200 text-[#64748B] hover:text-[#172B3A]'
                        }`}
                      >
                        Chia đều
                      </button>
                    </div>
                  </div>

                  <div className="flex items-end">
                    {quizScoreMode === 'fixed' && (
                      <div className="space-y-1.5 w-full text-left">
                        <label className="text-xs font-semibold text-[#172B3A] block">
                          Số điểm cố định mỗi câu:
                        </label>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="number"
                            min="1"
                            value={fixedPointsValue}
                            onChange={(e) => setFixedPointsValue(Math.max(1, Number(e.target.value)))}
                            className="w-24 min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl font-bold font-mono tabular-nums text-xs text-[#172B3A] bg-white"
                          />
                          <span className="text-[#64748B] font-medium tabular-nums">
                            điểm/câu (Tổng: {fixedPointsValue * questions.length}đ)
                          </span>
                        </div>
                      </div>
                    )}

                    {quizScoreMode === 'equal' && (
                      <div className="space-y-1.5 w-full text-left">
                        <label className="text-xs font-semibold text-[#172B3A] block">
                          Tổng thang điểm mục tiêu:
                        </label>
                        <div className="flex items-center gap-2.5">
                          <input
                            type="number"
                            min="1"
                            value={totalQuizPoints}
                            onChange={(e) => setTotalQuizPoints(Math.max(1, Number(e.target.value)))}
                            className="w-24 min-h-[38px] px-3 py-1.5 border border-slate-200 rounded-xl font-bold font-mono tabular-nums text-xs text-[#172B3A] bg-white"
                          />
                          <span className="text-[#64748B] font-medium tabular-nums">
                            điểm (TB: {parseFloat((totalQuizPoints / (questions.length || 1)).toFixed(1))}đ/câu)
                          </span>
                        </div>
                      </div>
                    )}

                    {quizScoreMode === 'manual' && (
                      <div className="p-3 bg-white rounded-xl border border-[#CCFBF1] flex items-center gap-2 w-full text-left">
                        <Sparkles className="h-4 w-4 text-[#0F766E] shrink-0" />
                        <span className="text-xs text-[#172B3A] font-medium leading-snug">
                          Bạn có thể chỉnh điểm riêng cho từng câu hỏi ở danh sách bên dưới.
                        </span>
                      </div>
                    )}
                  </div>
                </motion.div>
              )}
            </div>

            {/* List of Questions */}
            <div className="space-y-4">
              <div className="flex flex-wrap justify-between items-center gap-3 px-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-display font-bold text-base text-[#172B3A]">
                    Danh sách câu hỏi đã bóc tách
                  </h3>
                  <span className="bg-[#F0FDFA] text-[#0F766E] border border-[#CCFBF1] px-2.5 py-0.5 rounded-lg text-xs font-semibold tabular-nums">
                    {questions.length} câu
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddBlankQuestion}
                  className="min-h-[40px] px-3.5 py-2 border border-dashed border-[#0F766E] bg-[#F0FDFA]/60 hover:bg-[#F0FDFA] text-[#0F766E] rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>Thêm câu hỏi mới</span>
                </button>
              </div>

              {questions.length === 0 ? (
                <div className="bg-white border border-dashed border-slate-300 p-10 rounded-2xl text-center space-y-2">
                  <AlertCircle className="h-8 w-8 text-slate-400 mx-auto" />
                  <p className="font-semibold text-[#172B3A] text-sm">Chưa có câu hỏi nào trong danh sách</p>
                  <p className="text-[#64748B] text-xs">
                    Hãy bấm "Thêm câu hỏi mới" hoặc quay lại tải tệp Word khác.
                  </p>
                </div>
              ) : (
                questions.map((q, qIdx) => (
                  <div
                    key={q.id}
                    className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 shadow-[var(--shadow-card)] hover:border-[#14B8A6] transition-colors text-left"
                  >
                    <div className="flex flex-col lg:flex-row gap-4 items-start justify-between">
                      {/* Left: Title & Options */}
                      <div className="flex-1 w-full space-y-3.5 min-w-0">
                        <div className="flex items-start gap-3">
                          <span className="font-mono tabular-nums font-bold text-xs text-[#0F766E] bg-[#F0FDFA] px-2.5 py-1.5 rounded-lg border border-[#CCFBF1] shrink-0">
                            {qIdx + 1}
                          </span>
                          <input
                            type="text"
                            value={q.title}
                            onChange={(e) => handleUpdateQuestionTitle(q.id, e.target.value)}
                            className="w-full font-semibold text-xs sm:text-sm text-[#172B3A] focus:outline-none border-b border-transparent focus:border-[#0F766E] py-1"
                            placeholder="Nhập nội dung câu hỏi..."
                          />
                        </div>

                        {['MULTIPLE_CHOICE', 'CHECKBOX', 'DROP_DOWN'].includes(q.type) && (
                          <div className="pl-0 sm:pl-10 space-y-2">
                            <span className="text-xs font-semibold text-[#64748B] block">
                              Các lựa chọn đáp án:
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              {q.options.map((opt, oIdx) => (
                                <div
                                  key={oIdx}
                                  className="flex items-center gap-2 border border-slate-200 rounded-xl px-3 py-2 bg-[#F8FAFC] group"
                                >
                                  <div className="w-2 h-2 rounded-full bg-slate-300 shrink-0" />
                                  <input
                                    type="text"
                                    value={opt}
                                    onChange={(e) => handleEditOption(q.id, oIdx, e.target.value)}
                                    className="flex-1 min-w-0 text-xs font-medium text-[#172B3A] focus:outline-none bg-transparent"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleRemoveOption(q.id, oIdx)}
                                    className="sm:opacity-0 sm:group-hover:opacity-100 text-slate-400 hover:text-red-600 transition-opacity p-1 cursor-pointer"
                                    title="Xóa lựa chọn"
                                    aria-label="Xóa lựa chọn"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() => handleAddOption(q.id)}
                              className="min-h-[34px] text-xs font-semibold text-[#0F766E] hover:text-[#0D5E58] inline-flex items-center gap-1 pt-1 cursor-pointer"
                            >
                              <Plus className="h-3.5 w-3.5" />
                              <span>Thêm lựa chọn đáp án</span>
                            </button>
                          </div>
                        )}

                        {isQuizMode && (
                          <div className="pl-0 sm:pl-10 pt-3 border-t border-slate-100 flex flex-wrap gap-3 items-center text-xs">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-semibold text-[#64748B]">Điểm số:</span>
                              {quizScoreMode === 'manual' ? (
                                <input
                                  type="number"
                                  min="0"
                                  value={q.points !== undefined ? q.points : 1}
                                  onChange={(e) => handleUpdatePoints(q.id, Number(e.target.value))}
                                  className="w-16 min-h-[34px] px-2 py-1 text-xs font-bold font-mono tabular-nums border border-slate-200 rounded-lg text-[#172B3A] bg-[#F8FAFC] focus:bg-white text-center"
                                />
                              ) : (
                                <span className="bg-[#F0FDFA] text-[#0F766E] font-mono tabular-nums font-bold text-xs px-2.5 py-1 rounded-lg border border-[#CCFBF1]">
                                  {getQuestionPoints(q)}đ
                                </span>
                              )}
                            </div>

                            {['MULTIPLE_CHOICE', 'CHECKBOX', 'DROP_DOWN'].includes(q.type) ? (
                              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                                <span className="text-xs font-semibold text-[#64748B] shrink-0">
                                  Đáp án đúng:
                                </span>
                                <select
                                  value={q.correctAnswer || ''}
                                  onChange={(e) => handleUpdateCorrectAnswer(q.id, e.target.value)}
                                  className="min-h-[36px] text-xs font-semibold text-[#172B3A] border border-slate-200 bg-white rounded-xl py-1.5 px-3 cursor-pointer flex-1 max-w-xs truncate focus:outline-none focus:border-[#0F766E]"
                                >
                                  <option value="">-- Chọn đáp án đúng --</option>
                                  {q.options.map((opt, oIdx) => (
                                    <option key={oIdx} value={opt}>
                                      {opt}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                                <span className="text-xs font-semibold text-[#64748B] shrink-0">
                                  Từ khóa đáp án:
                                </span>
                                <input
                                  type="text"
                                  value={q.correctAnswer || ''}
                                  onChange={(e) => handleUpdateCorrectAnswer(q.id, e.target.value)}
                                  placeholder="Nhập từ khóa đáp án đúng"
                                  className="flex-1 min-h-[36px] px-3 py-1.5 border border-slate-200 rounded-xl text-xs font-medium text-[#172B3A] bg-white focus:outline-none focus:border-[#0F766E]"
                                />
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      {/* Right: Controls block */}
                      <div className="w-full lg:w-48 flex flex-row lg:flex-col gap-2 shrink-0 border-t lg:border-t-0 border-slate-100 pt-3 lg:pt-0">
                        <div className="flex-1 lg:flex-initial">
                          <select
                            value={q.type}
                            onChange={(e) =>
                              handleUpdateQuestionType(q.id, e.target.value as ParsedQuestion['type'])
                            }
                            className="min-h-[38px] text-xs font-semibold text-[#172B3A] border border-slate-200 bg-[#F8FAFC] rounded-xl py-2 px-3 w-full focus:outline-none focus:border-[#0F766E] cursor-pointer"
                          >
                            <option value="TEXT">Trả lời ngắn</option>
                            <option value="PARAGRAPH">Đoạn văn dài</option>
                            <option value="MULTIPLE_CHOICE">Trắc nghiệm (1 chọn)</option>
                            <option value="CHECKBOX">Hộp kiểm (Nhiều chọn)</option>
                            <option value="DROP_DOWN">Danh sách thả xuống</option>
                          </select>
                        </div>

                        <div className="flex items-center justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleToggleRequired(q.id)}
                            className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold border transition-colors flex items-center gap-1 cursor-pointer ${
                              q.required
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-white text-[#64748B] border-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <span>Bắt buộc</span>
                            {q.required && <Check className="h-3.5 w-3.5" />}
                          </button>

                          <button
                            type="button"
                            onClick={() => handleDeleteQuestion(q.id)}
                            className="min-h-[38px] min-w-[38px] flex items-center justify-center border border-slate-200 hover:border-red-200 text-slate-400 hover:text-red-600 bg-white hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
                            title="Xóa câu hỏi này"
                            aria-label="Xóa câu hỏi này"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Automation export & linking panel (MEDFORM Navy Theme) */}
            <div className="bg-[#101B2D] text-white rounded-2xl p-5 sm:p-6 border border-slate-800 shadow-lg space-y-4">
              <h4 className="text-sm font-display font-bold text-[#14B8A6] flex items-center gap-2">
                <Settings className="h-4.5 w-4.5" />
                <span>Phương thức khởi tạo &amp; Liên kết Google Sheets</span>
              </h4>

              <div className="space-y-4">
                {globalAppsScriptUrl ? (
                  <div className="bg-slate-900/70 border border-slate-700/80 p-4 rounded-xl flex items-start gap-3">
                    <input
                      type="checkbox"
                      id="use-apps-script-cb"
                      checked={useAppsScript}
                      onChange={(e) => setUseAppsScript(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-600 text-[#14B8A6] accent-[#14B8A6] shrink-0 cursor-pointer"
                    />
                    <div>
                      <label htmlFor="use-apps-script-cb" className="font-semibold text-xs sm:text-sm text-white block cursor-pointer">
                        Dùng Google Apps Script để tự động liên kết Form &amp; Sheets ngay (Khuyên dùng)
                      </label>
                      <span className="text-xs text-slate-300 block mt-1 leading-relaxed">
                        Tự động ghép nối biểu mẫu mới vào bảng tính trong thư mục mà không cần liên kết thủ công.
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="bg-amber-500/10 border border-amber-500/30 p-4 rounded-xl flex items-start gap-3">
                    <AlertCircle className="h-4.5 w-4.5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-semibold text-xs sm:text-sm text-amber-300 block">
                        Chưa thiết lập Web App Apps Script cho thư mục này (Không bắt buộc)
                      </span>
                      <span className="text-xs text-amber-100/80 block mt-1 leading-relaxed">
                        Hệ thống vẫn tạo Form và Google Sheet qua Google API tiêu chuẩn khi bạn nhấn <strong>Tạo Form &amp; Sheet</strong> bên dưới.
                      </span>
                    </div>
                  </div>
                )}

                {/* Google Sheet Connection Selector */}
                <div className="bg-slate-900/60 border border-slate-700/80 p-4 sm:p-5 rounded-xl space-y-4">
                  <div className="flex items-center gap-2 pb-2 border-b border-slate-800">
                    <FileSpreadsheet className="h-4.5 w-4.5 text-[#14B8A6]" />
                    <span className="font-semibold text-xs sm:text-sm text-white">
                      Liên kết Google Trang tính (Sheets)
                    </span>
                  </div>

                  {isLoadingSheets ? (
                    <div className="flex items-center gap-2 py-2 text-slate-300">
                      <Loader2 className="h-4 w-4 animate-spin text-[#14B8A6]" />
                      <span className="text-xs">Đang kiểm tra tệp Google Sheets trong thư mục...</span>
                    </div>
                  ) : existingSheets.length === 1 ? (
                    <div className="space-y-3">
                      <div className="flex items-start gap-2.5 bg-[#0F766E]/20 border border-[#14B8A6]/30 p-3.5 rounded-xl">
                        <Check className="h-4.5 w-4.5 text-[#14B8A6] shrink-0 mt-0.5" />
                        <div className="min-w-0 flex-1">
                          <span className="font-semibold text-xs text-[#14B8A6] block">
                            Tìm thấy 1 tệp Google Sheet trong thư mục:
                          </span>
                          <span className="text-xs font-mono text-white block mt-1 truncate bg-[#101B2D] px-2.5 py-1.5 rounded-lg border border-slate-700">
                            {existingSheets[0].name}
                          </span>
                          <span className="text-xs text-slate-300 block mt-1.5">
                            Biểu mẫu mới sẽ tự động liên kết với tệp Sheet sẵn có này.
                          </span>
                        </div>
                      </div>

                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setSheetConnectionMode('create_new');
                            setSelectedSheetId('');
                          }}
                          className="text-xs underline text-[#14B8A6] hover:text-white cursor-pointer"
                        >
                          Tôi muốn tạo tệp Sheets mới thay thế
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 text-xs leading-relaxed">
                      {existingSheets.length === 0 ? (
                        <div className="space-y-2">
                          <p className="text-slate-300">
                            Thư mục <span className="font-semibold text-white">"{folderName}"</span> chưa có tệp Google Sheets nào.
                          </p>
                          <div className="p-3 bg-[#101B2D] rounded-xl border border-slate-700 flex items-center gap-2.5">
                            <Check className="h-4 w-4 text-[#14B8A6] shrink-0" />
                            <span className="text-slate-200">
                              Tự động tạo tệp mới: <strong>{parsedTitle} (Responses)</strong>
                            </span>
                          </div>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <p className="text-slate-300">
                            Tìm thấy <strong className="text-white">{existingSheets.length} tệp Google Sheets</strong> trong thư mục. Chọn cách liên kết:
                          </p>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                setSheetConnectionMode('create_new');
                                setSelectedSheetId('');
                              }}
                              className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                                sheetConnectionMode === 'create_new'
                                  ? 'bg-[#0F766E]/25 border-[#14B8A6] text-white'
                                  : 'bg-[#101B2D] border-slate-700 text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              <div className="flex items-center gap-2 mb-1">
                                <div
                                  className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                                    sheetConnectionMode === 'create_new' ? 'border-[#14B8A6]' : 'border-slate-500'
                                  }`}
                                >
                                  {sheetConnectionMode === 'create_new' && (
                                    <div className="w-2 h-2 bg-[#14B8A6] rounded-full" />
                                  )}
                                </div>
                                <span className="font-semibold text-xs">Tạo tệp Sheets mới</span>
                              </div>
                              <p className="text-[11px] text-slate-400">Khởi tạo trang tính riêng cho biểu mẫu mới</p>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setSheetConnectionMode('link_existing');
                                if (existingSheets.length > 0 && !selectedSheetId) {
                                  setSelectedSheetId(existingSheets[0].id);
                                }
                              }}
                              className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                                sheetConnectionMode === 'link_existing'
                                  ? 'bg-[#0F766E]/25 border-[#14B8A6] text-white'
                                  : 'bg-[#101B2D] border-slate-700 text-slate-300 hover:border-slate-500'
                              }`}
                            >
                              <div className="flex items-center gap-2 mb-1">
                                <div
                                  className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center ${
                                    sheetConnectionMode === 'link_existing' ? 'border-[#14B8A6]' : 'border-slate-500'
                                  }`}
                                >
                                  {sheetConnectionMode === 'link_existing' && (
                                    <div className="w-2 h-2 bg-[#14B8A6] rounded-full" />
                                  )}
                                </div>
                                <span className="font-semibold text-xs">Chọn Sheets có sẵn</span>
                              </div>
                              <p className="text-[11px] text-slate-400">Ghi phản hồi vào trang tính đã có trong thư mục</p>
                            </button>
                          </div>

                          {sheetConnectionMode === 'link_existing' && (
                            <div className="space-y-1.5 bg-[#101B2D] p-3.5 rounded-xl border border-slate-700">
                              <label className="text-xs font-semibold text-slate-300 block">
                                Chọn tệp Google Sheets liên kết:
                              </label>
                              <select
                                value={selectedSheetId}
                                onChange={(e) => setSelectedSheetId(e.target.value)}
                                className="w-full min-h-[40px] bg-slate-900 border border-slate-600 text-white rounded-lg px-3 py-2 text-xs focus:outline-none focus:border-[#14B8A6] font-medium cursor-pointer"
                              >
                                {existingSheets.map((s) => (
                                  <option key={s.id} value={s.id} className="bg-[#101B2D]">
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!useAppsScript && sheetConnectionMode === 'create_new' && (
                  <div className="bg-slate-900/70 border border-slate-700/80 p-4 rounded-xl flex items-start gap-3">
                    <input
                      type="checkbox"
                      id="link-sheet-rest"
                      checked={linkSpreadsheet}
                      onChange={(e) => setLinkSpreadsheet(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-600 text-[#14B8A6] accent-[#14B8A6] shrink-0 cursor-pointer"
                    />
                    <div>
                      <label htmlFor="link-sheet-rest" className="font-semibold text-xs sm:text-sm text-white block cursor-pointer">
                        Tạo kèm tệp Google Sheets đồng bộ cùng tên
                      </label>
                      <span className="text-xs text-slate-300 block mt-1">
                        Khởi tạo đồng thời 1 trang tính mới trong thư mục để nhận câu trả lời.
                      </span>
                    </div>
                  </div>
                )}

                <div className="flex flex-col-reverse sm:flex-row justify-between items-stretch sm:items-center gap-3 border-t border-slate-800 pt-4">
                  <button
                    type="button"
                    onClick={handleReset}
                    className="min-h-[44px] text-xs font-semibold text-slate-300 hover:text-white transition-colors px-4 py-2 hover:bg-white/10 rounded-xl cursor-pointer"
                  >
                    Hủy tệp nguồn
                  </button>
                  <button
                    type="button"
                    onClick={handleCreateAutomationFiles}
                    disabled={isCreating}
                    className="min-h-[46px] px-6 py-2.5 bg-[#14B8A6] hover:bg-[#0F766E] text-white cursor-pointer rounded-xl text-xs sm:text-sm font-bold shadow-sm flex items-center justify-center gap-2 transition-colors disabled:bg-slate-700 disabled:text-slate-400"
                  >
                    {isCreating ? (
                      <div className="flex items-center gap-2 text-left">
                        <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                        <div className="flex flex-col">
                          <span className="font-semibold text-xs">Đang tạo biểu mẫu...</span>
                          <span className="text-[11px] text-teal-100 leading-tight">
                            {creationStage || 'Vui lòng chờ giây lát'}
                          </span>
                        </div>
                      </div>
                    ) : (
                      <>
                        <Play className="h-4 w-4 shrink-0" />
                        <span>Kích hoạt Tạo Form &amp; Sheet</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          </motion.div>
        ) : (
          /* SECTION 3: SUCCESS RESULT STATE */
          <motion.div
            key="success-card"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="bg-white rounded-2xl border border-[#99F6E4] p-6 sm:p-8 shadow-[var(--shadow-card)] space-y-6 text-center relative overflow-hidden"
          >
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-[#0F766E]" />

            <div className="pt-2 space-y-3">
              <div className="p-3.5 bg-emerald-50 text-emerald-600 rounded-2xl w-fit mx-auto border border-emerald-200">
                <CheckCircle2 className="h-8 w-8" />
              </div>
              <div>
                <h3 className="font-display font-bold text-lg sm:text-xl text-[#172B3A]">
                  Khởi tạo và đồng bộ thành công
                </h3>
                <p className="text-[#64748B] text-xs sm:text-sm mt-1">
                  Google Form và Google Sheets mới đã được lưu trực tiếp trong thư mục Drive của bạn.
                </p>
              </div>
            </div>

            <div className="max-w-md mx-auto space-y-2.5">
              {creationResult.formEditUrl && (
                <a
                  href={creationResult.formEditUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-4 py-3.5 border border-slate-200 rounded-xl hover:border-[#0F766E] hover:bg-[#F8FAFC] transition-colors text-left group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 bg-[#F0FDFA] text-[#0F766E] rounded-lg shrink-0">
                      <FileText className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        Mở chỉnh sửa Google Form
                      </span>
                      <span className="text-xs text-[#64748B] truncate block">
                        Kiểm tra và chỉnh sửa câu hỏi trên Google Forms
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-[#0F766E] shrink-0" />
                </a>
              )}

              {creationResult.formResponseUrl && (
                <a
                  href={creationResult.formResponseUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-4 py-3.5 border border-slate-200 rounded-xl hover:border-[#2563EB] hover:bg-[#F8FAFC] transition-colors text-left group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 bg-blue-50 text-[#2563EB] rounded-lg shrink-0">
                      <Eye className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        Mở liên kết gửi phản hồi
                      </span>
                      <span className="text-xs text-[#64748B] truncate block">
                        Gửi link này cho người tham gia khảo sát
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-[#2563EB] shrink-0" />
                </a>
              )}

              {creationResult.sheetUrl && (
                <a
                  href={creationResult.sheetUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-4 py-3.5 border border-slate-200 rounded-xl hover:border-emerald-500 hover:bg-[#F8FAFC] transition-colors text-left group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg shrink-0">
                      <FileSpreadsheet className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <span className="font-semibold text-xs sm:text-sm text-[#172B3A] block">
                        Mở tệp Google Sheets liên kết
                      </span>
                      <span className="text-xs text-[#64748B] truncate block">
                        Xem bảng tính tiếp nhận câu trả lời
                      </span>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 text-slate-400 group-hover:text-emerald-600 shrink-0" />
                </a>
              )}
            </div>

            {creationResult.wasFallback && (
              <div className="max-w-md mx-auto bg-emerald-50/70 border border-emerald-200 rounded-xl p-4 sm:p-5 text-left space-y-3 text-xs">
                <div className="flex items-start gap-2.5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div>
                    <h4 className="font-bold text-[#172B3A] text-sm">
                      Đã tạo Biểu mẫu &amp; Trang tính thành công
                    </h4>
                    <p className="text-[#64748B] mt-1 leading-relaxed">
                      Để Google Form tự động đổ dữ liệu vào trang tính vừa tạo, bạn vui lòng nối 1 lần theo 4 bước sau:
                    </p>
                  </div>
                </div>

                <div className="border-t border-emerald-200/70 pt-3 space-y-2 text-xs text-[#172B3A] leading-relaxed">
                  <p>
                    <strong className="text-[#0F766E]">Bước 1:</strong> Mở nút <strong>"Mở chỉnh sửa Google Form"</strong> ở trên.
                  </p>
                  <p>
                    <strong className="text-[#0F766E]">Bước 2:</strong> Chọn thẻ <strong>"Câu trả lời" (Responses)</strong> ở đầu biểu mẫu.
                  </p>
                  <p>
                    <strong className="text-emerald-700">Bước 3:</strong> Nhấp vào biểu tượng <strong>"Liên kết với Trang tính" (Link to Sheets)</strong>.
                  </p>
                  <p>
                    <strong className="text-emerald-700">Bước 4:</strong> Chọn <strong>"Chọn trang tính hiện có"</strong> và trỏ đúng tệp Sheet vừa được tạo ở trên.
                  </p>
                </div>
              </div>
            )}

            <div className="border-t border-slate-100 pt-5 max-w-md mx-auto flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleReset}
                className="min-h-[44px] flex-1 py-2.5 px-4 border border-slate-300 hover:bg-slate-50 text-[#172B3A] font-semibold text-xs sm:text-sm rounded-xl transition-colors cursor-pointer"
              >
                Tạo Form khác
              </button>
              <button
                type="button"
                onClick={() => onSuccess()}
                className="min-h-[44px] flex-1 py-2.5 px-4 bg-[#0F766E] hover:bg-[#0D5E58] text-white font-semibold text-xs sm:text-sm rounded-xl shadow-sm transition-colors cursor-pointer"
              >
                Quay lại danh sách Form
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
