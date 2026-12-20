/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AnswerVerificationStatus,
  DocumentWarningSummary,
  ParsedAnswerKeyEntry,
  ParsedQuizDocument,
  ParsedQuizQuestion,
  QuestionWarning,
  QuizGroup,
  QuizOption,
  QuizQuestionType,
} from './quizTypes';

const LETTERS = 'ABCDEFGHIJKL'.split('');

function makeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

function stripInlineTags(text: string): string {
  return (text || '')
    .replace(/<\/?(?:b|strong|u|em|i)>/gi, '')
    .replace(/\[\[TABLE_START\]\]|\[\[TABLE_END\]\]|\[\[PAGE_BREAK\]\]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeForCompare(text: string): string {
  return stripInlineTags(text)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function detectExplicitBoldOrUnderline(rawText: string): boolean {
  const trimmed = rawText.trim();
  if (!trimmed) return false;
  if (/<b>[\s\S]*<\/b>/i.test(trimmed)) return true;
  if (/<strong>[\s\S]*<\/strong>/i.test(trimmed)) return true;
  if (/<u>[\s\S]*<\/u>/i.test(trimmed)) return true;
  if (/\*\*[^*]+\*\*/.test(trimmed)) return true;
  if (/__[^_]+__/.test(trimmed)) return true;
  return false;
}

function cleanOptionText(raw: string): { text: string; markedCorrect: boolean } {
  let working = raw.trim();
  let markedCorrect = false;

  // Check if option text itself contains wrapping markers
  if (
    /^\*\*[\s\S]+\*\*$/.test(working) ||
    /^__[\s\S]+__$/.test(working) ||
    /^<[bu]>[\s\S]+<\/[bu]>$/i.test(working)
  ) {
    markedCorrect = true;
  }

  // Leading/trailing asterisk marker like "*Nội dung" or "Nội dung*"
  const plainTemp = stripInlineTags(working);
  if (/^\*[^*]/.test(plainTemp) || /[^*]\*$/.test(plainTemp)) {
    markedCorrect = true;
  }

  working = stripInlineTags(working)
    .replace(/^\*\*|\*\*$/g, '')
    .replace(/^__|__$/g, '')
    .replace(/^\*\s*|\s*\*$/g, '')
    .trim();

  return { text: working, markedCorrect };
}

/**
 * Determine whether a line is a section/group heading (NOT a question or answer key header).
 */
function matchGroupHeader(cleanLine: string): { isGroup: boolean; title: string } | null {
  if (!cleanLine || cleanLine.length > 140) return null;
  if (/^câu\s+\d+/i.test(cleanLine) || /^question\s+\d+/i.test(cleanLine)) return null;
  if (/^[A-F][\.\)\-:]\s+/.test(cleanLine)) return null;
  if (isAnswerKeyHeader(cleanLine)) return null;

  const patterns = [
    /^(PHẦN|PART)\s+(?:[IVX]+|\d+)(?:\s*[\.\:\-–—]\s*.+)?$/i,
    /^(NHÓM|BỘ CÂU HỎI|CHỦ ĐỀ|CHƯƠNG|MỤC)\s*(?:[IVX]+|\d+)(?:\s*[\.\:\-–—]\s*.+)?$/i,
    /^(LƯỢNG GIÁ\s+(?:ĐẦU VÀO|ĐẦU RA|ĐẦU DA|SAU ĐÀO TẠO|TRƯỚC ĐÀO TẠO).*)$/i,
    /^(BÀI KIỂM TRA\s+(?:ĐẦU VÀO|ĐẦU RA|ĐẦU DA|ĐÁNH GIÁ|LƯỢNG GIÁ|SỐ\s*\d+).*)$/i,
    /^(ĐỀ\s+(?:THI|KIỂM TRA|SỐ)\s*(?:[IVX]+|\d+).*)$/i,
  ];

  for (const p of patterns) {
    if (p.test(cleanLine)) {
      return { isGroup: true, title: cleanLine.replace(/[\:\-–—\s]+$/, '').trim() };
    }
  }
  return null;
}

/**
 * Detect Answer Key section header lines.
 */
function isAnswerKeyHeader(cleanLine: string): boolean {
  const norm = normalizeForCompare(cleanLine);
  if (!norm) return false;
  if (norm.length > 90) return false;

  const keyPhrases = [
    /^dap an\b/,
    /^bang dap an\b/,
    /^dap an dung\b/,
    /^key answer\b/,
    /^answer key\b/,
    /^answers\b/,
    /^huong dan cham\b/,
    /^dap an phan\b/,
    /^dap an nhom\b/,
    /^dap an de\b/,
    /^dap an luong gia\b/,
  ];

  // Exclude actual questions asking about "đáp án nào đúng"
  if (/^cau\s+\d+/.test(norm) || norm.includes('?') || norm.includes('chon dap an')) {
    return false;
  }

  return keyPhrases.some((rx) => rx.test(norm));
}

/**
 * Determine if a line itself looks strictly like compact answer-key pairs,
 * e.g.: "1A – 2A – 3D – 4D", "1. A  2. B  3. C", "Câu 1: A; Câu 2: B"
 */
function parseCompactAnswerPairs(line: string): Array<{ questionNumber: number; answerLabels: string[]; raw: string }> {
  const cleaned = stripInlineTags(line)
    .replace(/^đáp\s*án(?:\s*đúng|\s*nhóm\s*\d+|\s*phần\s*[IVX\d]+)?\s*[:\-–—]?\s*/i, '')
    .replace(/^answer\s*key\s*[:\-–—]?\s*/i, '')
    .replace(/^key\s*answer\s*[:\-–—]?\s*/i, '')
    .replace(/[–—]/g, '-')
    .trim();

  if (!cleaned) return [];

  const entries: Array<{ questionNumber: number; answerLabels: string[]; raw: string }> = [];

  // Format A: "Câu 1: A; Câu 2: B, C"
  const cauRegex = /(?:câu|question|q)\s*(\d{1,3})\s*[\.\:\-\)]\s*([A-F](?:\s*[,/&+]\s*[A-F])*)(?=\s*(?:[;,|\-\/]|câu|question|q|$))/gi;
  let match: RegExpExecArray | null;
  while ((match = cauRegex.exec(cleaned)) !== null) {
    const num = parseInt(match[1], 10);
    const labels = match[2].toUpperCase().split(/[\s,/&+]+/).filter((l) => /^[A-F]$/.test(l));
    if (Number.isFinite(num) && labels.length > 0) {
      entries.push({ questionNumber: num, answerLabels: Array.from(new Set(labels)), raw: match[0].trim() });
    }
  }
  if (entries.length > 0) return entries;

  // Format B: Table-pipe format "| 1 | A | 2 | B |" or "| 1A | 2B |"
  if (cleaned.includes('|')) {
    const cells = cleaned.split('|').map((c) => c.trim()).filter(Boolean);
    // Pairs of (number, letter) across the row: | 1 | A | 6 | B |
    if (cells.length >= 2 && cells.length % 2 === 0) {
      let allPairsValid = true;
      const pipeEntries: Array<{ questionNumber: number; answerLabels: string[]; raw: string }> = [];
      for (let i = 0; i < cells.length; i += 2) {
        const numMatch = cells[i].match(/^(?:câu\s*)?(\d{1,3})[\.\):]?$/i);
        const ansMatch = cells[i + 1].match(/^([A-F](?:\s*[,/&+]\s*[A-F])*)$/i);
        if (numMatch && ansMatch) {
          const num = parseInt(numMatch[1], 10);
          const labels = ansMatch[1].toUpperCase().split(/[\s,/&+]+/).filter((l) => /^[A-F]$/.test(l));
          pipeEntries.push({ questionNumber: num, answerLabels: Array.from(new Set(labels)), raw: `${cells[i]}:${cells[i + 1]}` });
        } else {
          allPairsValid = false;
          break;
        }
      }
      if (allPairsValid && pipeEntries.length > 0) return pipeEntries;
    }

    // Cells containing "1A", "1.A", "1-A"
    const cellEntries: Array<{ questionNumber: number; answerLabels: string[]; raw: string }> = [];
    for (const c of cells) {
      const m = c.match(/^(?:câu\s*)?(\d{1,3})\s*[\.\:\-\)]?\s*([A-F](?:\s*[,/&+]\s*[A-F])*)$/i);
      if (m) {
        const num = parseInt(m[1], 10);
        const labels = m[2].toUpperCase().split(/[\s,/&+]+/).filter((l) => /^[A-F]$/.test(l));
        cellEntries.push({ questionNumber: num, answerLabels: Array.from(new Set(labels)), raw: c });
      }
    }
    if (cellEntries.length >= 1 && cellEntries.length >= cells.length - 1) return cellEntries;
    return [];
  }

  // Format C: "1A - 2A - 3D - 4D" or "1.A, 2.B, 3.C" or "1: A  2: B"
  // Ensure the line consists almost exclusively of answer pairs (to avoid matching normal prose)
  const tokenRegex = /(?:^|[\s,;\-\/])(\d{1,3})\s*[\.\:\-\)]?\s*([A-F](?:\s*[,/&+]\s*[A-F])*)(?=$|[\s,;\-\/])/gi;
  const matchedEntries: Array<{ questionNumber: number; answerLabels: string[]; raw: string }> = [];
  let matchedChars = 0;
  while ((match = tokenRegex.exec(cleaned)) !== null) {
    const num = parseInt(match[1], 10);
    const labels = match[2].toUpperCase().split(/[\s,/&+]+/).filter((l) => /^[A-F]$/.test(l));
    if (Number.isFinite(num) && num >= 1 && num <= 300 && labels.length > 0) {
      matchedEntries.push({ questionNumber: num, answerLabels: Array.from(new Set(labels)), raw: match[0].trim() });
      matchedChars += match[0].trim().length;
    }
  }

  // Strip delimiters and verify most of the line was answer tokens
  const strippedLen = cleaned.replace(/[\s,;\-\/\.:\(\)]+/g, '').length;
  const tokenContentLen = matchedEntries.reduce(
    (sum, e) => sum + String(e.questionNumber).length + e.answerLabels.join('').length,
    0
  );

  if (matchedEntries.length >= 1 && strippedLen > 0 && tokenContentLen / strippedLen >= 0.75) {
    return matchedEntries;
  }

  // Also accept single-line "1. A" when already inside an answer-key section (caller checks)
  if (matchedEntries.length === 1 && matchedChars >= cleaned.length - 2) {
    return matchedEntries;
  }

  return [];
}

/**
 * Parse table-based horizontal answer keys where one row holds question numbers
 * and the next row holds answer letters:
 *   | Câu    | 1 | 2 | 3 | 4 | 5 |
 *   | Đáp án | A | A | D | D | A |
 */
function parseHorizontalAnswerTable(
  numRow: string,
  ansRow: string
): Array<{ questionNumber: number; answerLabels: string[]; raw: string }> {
  const numCells = numRow.split('|').map((c) => stripInlineTags(c)).filter(Boolean);
  const ansCells = ansRow.split('|').map((c) => stripInlineTags(c)).filter(Boolean);
  if (numCells.length < 2 || ansCells.length < 2) return [];

  // Skip leading label cell like "Câu" / "Đáp án"
  const numStart = /^\d{1,3}$/.test(numCells[0].replace(/[\.\):]/g, '').trim()) ? 0 : 1;
  const ansStart = /^[A-F](?:\s*[,/&+]\s*[A-F])*$/i.test(ansCells[0].trim()) ? 0 : 1;

  const numbers = numCells.slice(numStart);
  const answers = ansCells.slice(ansStart);
  if (numbers.length === 0 || numbers.length !== answers.length) return [];

  const results: Array<{ questionNumber: number; answerLabels: string[]; raw: string }> = [];
  for (let i = 0; i < numbers.length; i++) {
    const nm = numbers[i].match(/^(?:câu\s*)?(\d{1,3})[\.\):]?$/i);
    const am = answers[i].match(/^([A-F](?:\s*[,/&+]\s*[A-F])*)$/i);
    if (!nm || !am) return [];
    const num = parseInt(nm[1], 10);
    const labels = am[1].toUpperCase().split(/[\s,/&+]+/).filter((l) => /^[A-F]$/.test(l));
    results.push({ questionNumber: num, answerLabels: Array.from(new Set(labels)), raw: `${numbers[i]}:${answers[i]}` });
  }
  return results;
}

/**
 * Safely split sequential inline options on a single line (e.g. "A. ...   B. ...   C. ...   D. ...")
 * WITHOUT breaking Vietnamese words starting with A/B/C/D like "Bộ Y tế", "Cấp cứu", "Điều dưỡng".
 */
function splitInlineSequentialOptions(rawLine: string): Array<{ label: string; text: string; markedCorrect: boolean }> {
  const cleanLine = stripInlineTags(rawLine);
  // Must start with "A." / "A)" / "*A." / "[A]" or contain at least A. and B. with explicit delimiter
  const markerRegex = /(?:^|\s{2,}|\t|\s)(\*?\s*\[?([A-F])\]?\s*[\.\)])\s+/g;
  const hits: Array<{ index: number; endIndex: number; label: string; starred: boolean }> = [];
  let m: RegExpExecArray | null;

  while ((m = markerRegex.exec(cleanLine)) !== null) {
    const letter = m[2];
    const fullPrefix = m[0];
    const markerStart = m.index + (fullPrefix.length - fullPrefix.trimStart().length);
    const endIndex = m.index + fullPrefix.length;
    hits.push({
      index: markerStart,
      endIndex,
      label: letter,
      starred: m[1].includes('*'),
    });
  }

  if (hits.length < 2) return [];

  // Keep only the longest strictly sequential prefix starting from 'A' (A, B, C, ...)
  const seq: typeof hits = [];
  let expectedIdx = 0;
  for (const h of hits) {
    if (h.label === LETTERS[expectedIdx]) {
      seq.push(h);
      expectedIdx += 1;
    } else if (expectedIdx === 0 && h.label === 'A') {
      seq.push(h);
      expectedIdx = 1;
    }
  }

  if (seq.length < 2) return [];

  // Verify the raw line actually has a prefix before A? Only split if A starts near beginning
  const prefixBeforeA = cleanLine.slice(0, seq[0].index).trim();
  if (prefixBeforeA.length > 0 && !/^(?:Câu|Question|Q|\d+)/i.test(prefixBeforeA)) {
    return [];
  }

  return seq.map((h, i) => {
    const nextStart = i + 1 < seq.length ? seq[i + 1].index : cleanLine.length;
    const rawOpt = cleanLine.slice(h.endIndex, nextStart).trim();
    const cleaned = cleanOptionText(rawOpt);
    return {
      label: h.label,
      text: cleaned.text,
      markedCorrect: h.starred || cleaned.markedCorrect,
    };
  });
}

function matchAnswerKeyGroupIndex(
  keyHeaderText: string,
  groups: QuizGroup[],
  currentKeyGroupCount: number
): number {
  if (groups.length === 0) return -1;
  const normKey = normalizeForCompare(keyHeaderText);

  // Explicit match by distinctive Vietnamese group keywords
  for (let i = 0; i < groups.length; i++) {
    const normGroup = normalizeForCompare(groups[i].title);
    if (!normGroup) continue;
    if (normKey.includes(normGroup) || normGroup.includes(normKey.replace(/^dap an\s*/, ''))) {
      return i;
    }
    if ((normKey.includes('dau vao') || normKey.includes('truoc dao tao')) && normGroup.includes('dau vao')) {
      return i;
    }
    if (
      (normKey.includes('dau ra') || normKey.includes('dau da') || normKey.includes('sau dao tao')) &&
      (normGroup.includes('dau ra') || normGroup.includes('dau da'))
    ) {
      return i;
    }
  }

  // Match by explicit number: "Đáp án nhóm 1", "Đáp án phần 2", "Phần I"
  const numMatch = normKey.match(/(?:nhom|phan|de|bo)\s*(\d+|i|ii|iii|iv|v)\b/);
  if (numMatch) {
    const token = numMatch[1];
    const romanMap: Record<string, number> = { i: 1, ii: 2, iii: 3, iv: 4, v: 5 };
    const idx1 = romanMap[token] || parseInt(token, 10);
    if (idx1 >= 1 && idx1 <= groups.length) {
      return idx1 - 1;
    }
  }

  // Sequential fallback if multiple answer blocks appear
  if (currentKeyGroupCount < groups.length) {
    return currentKeyGroupCount;
  }

  return 0;
}

/**
 * Full deterministic Vietnamese quiz parser (used directly for structured DOCX/text AND
 * as a cross-check / offline option alongside Gemini AI).
 */
export function parseStructuredQuizText(
  rawText: string,
  options?: {
    sourceFileName?: string;
    sourceFormat?: ParsedQuizDocument['sourceFormat'];
    extractionEngine?: ParsedQuizDocument['extractionEngine'];
  }
): ParsedQuizDocument {
  const sourceLines = (rawText || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  let docTitle = '';
  const descLines: string[] = [];
  const groups: QuizGroup[] = [];
  const questions: ParsedQuizQuestion[] = [];
  const answerKeyEntries: ParsedAnswerKeyEntry[] = [];

  let currentPage = 1;
  let currentGroup: QuizGroup | null = null;
  let currentQuestion: ParsedQuizQuestion | null = null;
  let inAnswerKeyMode = false;
  let currentKeyGroupIndex = -1;
  let currentKeyGroupTitle = '';
  let answerKeyBlocksSeen = 0;

  const ensureGroup = (title?: string): QuizGroup => {
    if (title) {
      const existing = groups.find((g) => normalizeForCompare(g.title) === normalizeForCompare(title));
      if (existing) {
        currentGroup = existing;
        return existing;
      }
      const created: QuizGroup = {
        id: makeId('grp'),
        order: groups.length + 1,
        title,
        sourcePage: currentPage,
      };
      groups.push(created);
      currentGroup = created;
      return created;
    }
    if (currentGroup) return currentGroup;
    const defaultGrp: QuizGroup = {
      id: makeId('grp'),
      order: 1,
      title: 'Phần 1: Câu hỏi trắc nghiệm',
      sourcePage: currentPage,
    };
    groups.push(defaultGrp);
    currentGroup = defaultGrp;
    return defaultGrp;
  };

  const finalizeCurrentQuestion = () => {
    if (!currentQuestion) return;
    currentQuestion.title = currentQuestion.title.replace(/\s+/g, ' ').trim();
    if (currentQuestion.options.length > 0 && currentQuestion.type === 'TEXT') {
      currentQuestion.type = 'MULTIPLE_CHOICE';
    }
    questions.push(currentQuestion);
    currentQuestion = null;
  };

  // Explicit question header patterns
  const explicitCauPattern = /^(?:câu|question|q)\s*(\d{1,3})\s*[\.\:\-–—\)\/]\s*(.*)$/i;
  const numberedPattern = /^(\d{1,3})\s*[\.\)\/]\s+(.+)$/;
  const singleChoicePattern = /^(\*?\s*\[?([A-F])\]?\s*[\.\)\-:])\s+(.+)$/;
  const explanationPattern = /^(?:giải thích|lời giải|chú thích|hướng dẫn|explanation)\s*[\:\-–—]\s*(.+)$/i;

  for (let i = 0; i < sourceLines.length; i++) {
    const rawLine = sourceLines[i];

    if (rawLine === '[[PAGE_BREAK]]') {
      currentPage += 1;
      continue;
    }
    if (rawLine === '[[TABLE_START]]' || rawLine === '[[TABLE_END]]') {
      continue;
    }

    const cleanLine = stripInlineTags(rawLine);
    if (!cleanLine) continue;

    // 1. Check horizontal answer-key table pairs (e.g., | Câu | 1 | 2 | followed by | Đáp án | A | B |)
    if (rawLine.startsWith('|') && i + 1 < sourceLines.length && sourceLines[i + 1].startsWith('|')) {
      const horiz = parseHorizontalAnswerTable(rawLine, sourceLines[i + 1]);
      if (horiz.length >= 2) {
        finalizeCurrentQuestion();
        const targetIdx = currentKeyGroupIndex >= 0 ? currentKeyGroupIndex : Math.max(0, Math.min(answerKeyBlocksSeen, groups.length - 1));
        if (!inAnswerKeyMode) {
          answerKeyBlocksSeen += 1;
          inAnswerKeyMode = true;
        }
        horiz.forEach((h) => {
          answerKeyEntries.push({
            groupIndex: targetIdx,
            groupTitle: currentKeyGroupTitle || groups[targetIdx]?.title,
            questionNumber: h.questionNumber,
            answerLabels: h.answerLabels,
            rawText: h.raw,
            sourcePage: currentPage,
          });
        });
        i += 1; // Consume paired answer row
        continue;
      }
    }

    // 2. Check Answer Key section header
    if (isAnswerKeyHeader(cleanLine)) {
      finalizeCurrentQuestion();
      inAnswerKeyMode = true;
      currentKeyGroupTitle = cleanLine;
      currentKeyGroupIndex = matchAnswerKeyGroupIndex(cleanLine, groups, answerKeyBlocksSeen);
      answerKeyBlocksSeen += 1;

      // Also parse inline answer pairs on the same line if present (e.g. "ĐÁP ÁN: 1A - 2B - 3C")
      const sameLinePairs = parseCompactAnswerPairs(cleanLine);
      sameLinePairs.forEach((p) => {
        answerKeyEntries.push({
          groupIndex: currentKeyGroupIndex,
          groupTitle: currentKeyGroupTitle,
          questionNumber: p.questionNumber,
          answerLabels: p.answerLabels,
          rawText: p.raw,
          sourcePage: currentPage,
        });
      });
      continue;
    }

    // 3. Check Group/Section header (even if previously in answer-key mode, a new group resets question mode!)
    const groupMatch = matchGroupHeader(cleanLine);
    if (groupMatch) {
      finalizeCurrentQuestion();
      // Check if this heading looks like an answer sub-header while in answer key mode
      if (inAnswerKeyMode && (normalizeForCompare(cleanLine).includes('dap an') || normalizeForCompare(cleanLine).includes('key'))) {
        currentKeyGroupTitle = groupMatch.title;
        currentKeyGroupIndex = matchAnswerKeyGroupIndex(groupMatch.title, groups, answerKeyBlocksSeen - 1);
        continue;
      }
      // If a group header appears AFTER answer key with a matching existing group title, assume it labels the next answer-key section
      const normTitle = normalizeForCompare(groupMatch.title);
      const alreadyExists = groups.findIndex((g) => normalizeForCompare(g.title) === normTitle);
      if (inAnswerKeyMode && alreadyExists !== -1 && i + 1 < sourceLines.length && parseCompactAnswerPairs(sourceLines[i + 1]).length > 0) {
        currentKeyGroupIndex = alreadyExists;
        currentKeyGroupTitle = groups[alreadyExists].title;
        continue;
      }
      inAnswerKeyMode = false;
      ensureGroup(groupMatch.title);
      continue;
    }

    // 4. Inside Answer Key section: collect answer pairs
    if (inAnswerKeyMode) {
      const pairs = parseCompactAnswerPairs(rawLine);
      if (pairs.length > 0) {
        // Detect if question numbers reset (e.g. reached 1 again) => next group!
        const lastForGroup = answerKeyEntries
          .filter((e) => e.groupIndex === currentKeyGroupIndex)
          .slice(-1)[0];
        if (
          lastForGroup &&
          pairs[0].questionNumber === 1 &&
          lastForGroup.questionNumber > 1 &&
          currentKeyGroupIndex + 1 < groups.length
        ) {
          currentKeyGroupIndex += 1;
          currentKeyGroupTitle = groups[currentKeyGroupIndex]?.title || '';
        }

        pairs.forEach((p) => {
          answerKeyEntries.push({
            groupIndex: currentKeyGroupIndex,
            groupTitle: currentKeyGroupTitle || groups[currentKeyGroupIndex]?.title,
            questionNumber: p.questionNumber,
            answerLabels: p.answerLabels,
            rawText: p.raw,
            sourcePage: currentPage,
          });
        });
        continue;
      }

      // Check if an explicit question line starts a NEW section after an inline answer key
      if (explicitCauPattern.test(cleanLine)) {
        inAnswerKeyMode = false;
      } else {
        continue;
      }
    }

    // 5. Inline Answer line inside a question block (e.g., "Đáp án đúng: B")
    const inlineAnsMatch = cleanLine.match(/^(?:đáp\s*án(?:\s*đúng)?|answer)\s*[:\-–—]\s*([A-F](?:\s*[,/&+]\s*[A-F])*)(?:\.|\s|$)/i);
    if (inlineAnsMatch && currentQuestion) {
      const labels = inlineAnsMatch[1].toUpperCase().split(/[\s,/&+]+/).filter((l) => /^[A-F]$/.test(l));
      const grpIdx = groups.findIndex((g) => g.id === currentQuestion!.groupId);
      if (currentQuestion.sourceQuestionNumber !== null) {
        answerKeyEntries.push({
          groupIndex: grpIdx,
          groupTitle: currentGroup?.title,
          questionNumber: currentQuestion.sourceQuestionNumber,
          answerLabels: Array.from(new Set(labels)),
          rawText: cleanLine,
          sourcePage: currentPage,
        });
      }
      currentQuestion.answerKeyLabel = labels.join(', ');
      currentQuestion.answerSource = 'inline_marker';
      currentQuestion.rawExtractedText += `\n${rawLine}`;
      continue;
    }

    // 6. Explanation line for current question
    const expMatch = cleanLine.match(explanationPattern);
    if (expMatch && currentQuestion) {
      currentQuestion.explanation = (currentQuestion.explanation ? `${currentQuestion.explanation} ` : '') + expMatch[1].trim();
      currentQuestion.rawExtractedText += `\n${rawLine}`;
      continue;
    }

    // 7. Question start detection
    const cauMatch = cleanLine.match(explicitCauPattern);
    const numMatch = !cauMatch ? cleanLine.match(numberedPattern) : null;
    const isLikelyQuestionStart =
      !!cauMatch ||
      (!!numMatch &&
        // Only treat "1. text" as a question when not inside a short answer key and looks like a sentence
        (parseCompactAnswerPairs(rawLine).length === 0));

    if (isLikelyQuestionStart) {
      finalizeCurrentQuestion();
      const grp = ensureGroup();
      const qNum = parseInt((cauMatch || numMatch)![1], 10);
      const qBody = (cauMatch || numMatch)![2].trim();

      // Check for inline sequential options right after question text
      const inlineOptsInQuestion = splitInlineSequentialOptions(qBody);
      let finalTitle = qBody;
      const parsedOptions: QuizOption[] = [];

      if (inlineOptsInQuestion.length >= 2) {
        const idxA = qBody.search(/\*?\s*\[?A\]?\s*[\.\)]\s+/);
        if (idxA > 0) finalTitle = qBody.slice(0, idxA).trim();
        inlineOptsInQuestion.forEach((opt) => {
          parsedOptions.push({
            id: makeId('opt'),
            label: opt.label,
            text: opt.text,
            markedCorrectInSource: opt.markedCorrect,
            confidence: 90,
          });
        });
      }

      const groupQuestionsCount = questions.filter((q) => q.groupId === grp.id).length;
      const ptsMatch = finalTitle.match(/\((\d+(?:[.,]\d+)?)\s*(?:điểm|đ)\)/i);
      const extractedPoints = ptsMatch ? Math.max(1, Math.round(parseFloat(ptsMatch[1].replace(',', '.')))) : 1;

      currentQuestion = {
        id: makeId('q'),
        groupId: grp.id,
        orderInGroup: groupQuestionsCount + 1,
        globalOrder: questions.length + 1,
        sourceQuestionNumber: Number.isFinite(qNum) ? qNum : groupQuestionsCount + 1,
        title: finalTitle.replace(/\((\d+(?:[.,]\d+)?)\s*(?:điểm|đ)\)/i, '').trim(),
        type: parsedOptions.length > 0 ? 'MULTIPLE_CHOICE' : 'TEXT',
        options: parsedOptions,
        correctAnswerIndices: [],
        correctAnswer: '',
        correctAnswers: [],
        points: extractedPoints,
        required: true,
        answerStatus: 'missing',
        answerSource: 'none',
        confidence: finalTitle.length > 3 ? 92 : 60,
        optionConfidence: parsedOptions.length >= 2 ? 90 : 75,
        answerConfidence: 0,
        sourcePage: currentPage,
        rawExtractedText: rawLine,
        warnings: [],
        excluded: false,
        notGraded: false,
        markedForReview: false,
        containsMediaNote: /\[Hình ảnh/i.test(rawLine) || rawLine.includes('|'),
      };
      continue;
    }

    // 8. Check inline multiple options on a standalone line (e.g. "A. ...   B. ...   C. ...   D. ...")
    if (currentQuestion) {
      const inlineOpts = splitInlineSequentialOptions(rawLine);
      if (inlineOpts.length >= 2) {
        currentQuestion.type = 'MULTIPLE_CHOICE';
        inlineOpts.forEach((opt) => {
          currentQuestion!.options.push({
            id: makeId('opt'),
            label: opt.label,
            text: opt.text,
            markedCorrectInSource: opt.markedCorrect,
            confidence: 88,
          });
        });
        currentQuestion.rawExtractedText += `\n${rawLine}`;
        continue;
      }

      // 9. Single option line: "A. ...", "B) ...", "*C. ..." or bold/underlined option line
      const singleOpt = cleanLine.match(singleChoicePattern);
      if (singleOpt) {
        const prefixRaw = singleOpt[1];
        const label = singleOpt[2].toUpperCase();
        const rawBodyAfterLabel = rawLine.replace(/^[\s\*]*\[?[A-F]\]?\s*[\.\)\-:]\s*/i, '').trim();
        const isMarked =
          prefixRaw.includes('*') ||
          detectExplicitBoldOrUnderline(rawLine) ||
          detectExplicitBoldOrUnderline(rawBodyAfterLabel);
        const cleaned = cleanOptionText(singleOpt[3]);

        // Prevent mistaking a new sentence like "A. Something" in a paragraph when A..F already finished
        if (currentQuestion.options.length === 0 || !currentQuestion.options.some((o) => o.label === label)) {
          currentQuestion.type = 'MULTIPLE_CHOICE';
          currentQuestion.options.push({
            id: makeId('opt'),
            label,
            text: cleaned.text,
            markedCorrectInSource: isMarked || cleaned.markedCorrect,
            confidence: cleaned.text.length > 0 ? 94 : 50,
          });
          currentQuestion.rawExtractedText += `\n${rawLine}`;
          continue;
        }
      }

      // 10. Multi-line continuation: append to last option if options already started, else append to question title
      if (currentQuestion.options.length > 0) {
        const lastOpt = currentQuestion.options[currentQuestion.options.length - 1];
        lastOpt.text = `${lastOpt.text} ${cleanLine}`.replace(/\s+/g, ' ').trim();
      } else {
        currentQuestion.title = `${currentQuestion.title} ${cleanLine}`.replace(/\s+/g, ' ').trim();
      }
      if (/\[Hình ảnh/i.test(rawLine) || rawLine.includes('|')) {
        currentQuestion.containsMediaNote = true;
      }
      currentQuestion.rawExtractedText += `\n${rawLine}`;
      continue;
    }

    // 11. Before the first question: collect title & description
    if (!docTitle) {
      docTitle = cleanLine;
    } else {
      descLines.push(cleanLine);
    }
  }

  finalizeCurrentQuestion();

  // Apply answer key matching & inline markers + strict validation
  const doc: ParsedQuizDocument = {
    id: makeId('doc'),
    title: docTitle || (options?.sourceFileName ? options.sourceFileName.replace(/\.[^.]+$/, '') : 'Biểu mẫu trắc nghiệm mới'),
    description: descLines.join('\n').trim(),
    sourceFileName: options?.sourceFileName,
    sourceFormat: options?.sourceFormat || 'text',
    extractionEngine: options?.extractionEngine || 'structured_docx_local',
    totalPages: currentPage,
    groups,
    questions,
    answerKeyEntries,
    documentWarnings: [],
    rawSourceText: rawText,
    processedAt: new Date().toISOString(),
  };

  return applyAnswerKeysAndValidate(doc);
}

/**
 * Reconcile Answer Key entries and inline markers against parsed questions strictly by group + question number.
 * Never fabricates missing answers and never blindly assigns by line position.
 */
export function applyAnswerKeysAndValidate(doc: ParsedQuizDocument): ParsedQuizDocument {
  const groups = doc.groups.length > 0
    ? doc.groups
    : [{ id: makeId('grp'), order: 1, title: 'Phần 1: Câu hỏi trắc nghiệm' }];

  const groupIndexById = new Map<string, number>();
  groups.forEach((g, idx) => groupIndexById.set(g.id, idx));

  // Index answer key entries by (groupIndex, questionNumber)
  const keyMap = new Map<string, ParsedAnswerKeyEntry[]>();
  const globalKeyMap = new Map<number, ParsedAnswerKeyEntry[]>();

  doc.answerKeyEntries.forEach((entry) => {
    const k = `${entry.groupIndex}::${entry.questionNumber}`;
    const list = keyMap.get(k) || [];
    list.push(entry);
    keyMap.set(k, list);

    const gList = globalKeyMap.get(entry.questionNumber) || [];
    gList.push(entry);
    globalKeyMap.set(entry.questionNumber, gList);
  });

  // Track if document actually has multiple groups that reset numbering
  const hasMultipleGroups = groups.length > 1;

  const updatedQuestions: ParsedQuizQuestion[] = doc.questions.map((q, idx) => {
    const gIdx = groupIndexById.get(q.groupId) ?? 0;
    const qNum = q.sourceQuestionNumber ?? q.orderInGroup;

    // Normalize option labels (A, B, C, D...)
    const normalizedOptions: QuizOption[] = (q.options || []).map((opt, oIdx) => ({
      ...opt,
      label: opt.label ? opt.label.toUpperCase() : LETTERS[oIdx] || String(oIdx + 1),
      text: stripInlineTags(opt.text),
    }));

    const isChoiceType = q.type === 'MULTIPLE_CHOICE' || q.type === 'CHECKBOX' || q.type === 'DROP_DOWN';
    let correctIndices = [...(q.correctAnswerIndices || [])];
    let answerStatus: AnswerVerificationStatus = q.answerStatus || 'missing';
    let answerSource = q.answerSource || 'none';
    let answerKeyLabel = q.answerKeyLabel || '';
    let answerConfidence = q.answerConfidence || 0;
    const extraWarnings: QuestionWarning[] = [];

    // Only auto-reconcile from answer keys if user hasn't manually edited answer
    if (answerSource !== 'manual' && isChoiceType) {
      const exactGroupMatches = keyMap.get(`${gIdx}::${qNum}`) || [];
      const fallbackMatches =
        exactGroupMatches.length > 0
          ? exactGroupMatches
          : !hasMultipleGroups
          ? globalKeyMap.get(qNum) || []
          : (keyMap.get(`-1::${qNum}`) || []);

      // Inline source markers (bold/underline/*) on options
      const inlineMarkedIndices: number[] = [];
      normalizedOptions.forEach((opt, oIdx) => {
        if (opt.markedCorrectInSource) inlineMarkedIndices.push(oIdx);
      });

      if (fallbackMatches.length > 0) {
        const allLabels = Array.from(new Set(fallbackMatches.flatMap((m) => m.answerLabels)));
        const hasConflict = allLabels.length > 1 && fallbackMatches.length > 1;
        const matchedIndices: number[] = [];
        let hasInvalidLabel = false;

        allLabels.forEach((lbl) => {
          const foundIdx = normalizedOptions.findIndex((o) => o.label.toUpperCase() === lbl.toUpperCase());
          if (foundIdx !== -1) {
            matchedIndices.push(foundIdx);
          } else {
            const alphaIdx = LETTERS.indexOf(lbl.toUpperCase());
            if (alphaIdx >= 0 && alphaIdx < normalizedOptions.length) {
              matchedIndices.push(alphaIdx);
            } else {
              hasInvalidLabel = true;
            }
          }
        });

        correctIndices = Array.from(new Set(matchedIndices)).sort((a, b) => a - b);
        answerKeyLabel = allLabels.join(', ');
        answerSource = 'answer_key';

        if (hasConflict) {
          answerStatus = 'needs_review';
          answerConfidence = 45;
          extraWarnings.push({
            code: 'CONFLICTING_ANSWER',
            severity: 'error',
            message: `Phát hiện nhiều đáp án khác nhau trong bảng đáp án cho câu ${qNum}: ${allLabels.join(', ')}.`,
          });
        } else if (hasInvalidLabel) {
          answerStatus = 'needs_review';
          answerConfidence = 35;
          extraWarnings.push({
            code: 'ANSWER_OPTION_MISMATCH',
            severity: 'error',
            message: `Đáp án "${allLabels.join(', ')}" không khớp với phương án hiện có của câu hỏi.`,
          });
        } else if (correctIndices.length > 1 && q.type === 'MULTIPLE_CHOICE') {
          answerStatus = 'needs_review';
          answerConfidence = 60;
          extraWarnings.push({
            code: 'MULTI_ANSWER_ON_SINGLE_CHOICE',
            severity: 'warning',
            message: `Câu hỏi có nhiều đáp án đúng (${allLabels.join(', ')}) nhưng đang đặt loại "Chọn 1 đáp án".`,
          });
        } else if (correctIndices.length >= 1) {
          answerStatus = fallbackMatches.some((m) => m.ambiguous) ? 'needs_review' : 'verified';
          answerConfidence = answerStatus === 'verified' ? 96 : 55;

          // Cross-check conflict with inline marker if both exist
          if (
            inlineMarkedIndices.length > 0 &&
            inlineMarkedIndices.join(',') !== correctIndices.join(',')
          ) {
            answerStatus = 'needs_review';
            answerConfidence = 50;
            extraWarnings.push({
              code: 'CONFLICTING_ANSWER',
              severity: 'warning',
              message: `Đáp án đánh dấu trực tiếp (${inlineMarkedIndices.map((i) => normalizedOptions[i]?.label).join(', ')}) khác với bảng đáp án (${allLabels.join(', ')}).`,
            });
          }
        }
      } else if (inlineMarkedIndices.length > 0) {
        correctIndices = inlineMarkedIndices;
        answerSource = 'inline_marker';
        answerKeyLabel = inlineMarkedIndices.map((i) => normalizedOptions[i]?.label).join(', ');
        if (inlineMarkedIndices.length > 1 && q.type === 'MULTIPLE_CHOICE') {
          answerStatus = 'needs_review';
          answerConfidence = 60;
          extraWarnings.push({
            code: 'MULTI_ANSWER_ON_SINGLE_CHOICE',
            severity: 'warning',
            message: `Phát hiện nhiều phương án được in đậm/gạch chân (${answerKeyLabel}). Vui lòng kiểm tra hoặc đổi sang dạng Checkboxes.`,
          });
        } else {
          answerStatus = 'verified';
          answerConfidence = 88;
        }
      } else if (correctIndices.length > 0) {
        // Keep answers previously extracted directly by AI when verified against options
        const valid = correctIndices.filter((i) => i >= 0 && i < normalizedOptions.length);
        correctIndices = valid;
        if (valid.length === 0) {
          answerStatus = 'missing';
          answerConfidence = 0;
        }
      } else {
        answerStatus = 'missing';
        answerConfidence = 0;
      }
    }

    const correctTexts = correctIndices
      .map((i) => normalizedOptions[i]?.text)
      .filter((t): t is string => Boolean(t));

    return {
      ...q,
      globalOrder: idx + 1,
      options: normalizedOptions,
      correctAnswerIndices: correctIndices,
      correctAnswers: correctTexts,
      correctAnswer: correctTexts[0] || '',
      answerStatus,
      answerSource,
      answerKeyLabel,
      answerConfidence,
      warnings: extraWarnings,
    };
  });

  return validateQuizDocument({
    ...doc,
    groups,
    questions: updatedQuestions,
  });
}

/**
 * Run all 10+ automated integrity checks on the extracted quiz document.
 */
export function validateQuizDocument(doc: ParsedQuizDocument): ParsedQuizDocument {
  const documentWarnings: DocumentWarningSummary[] = [];
  const seenTitles = new Map<string, number>();

  // Count questions per group & numbering continuity
  const groupQuestionsMap = new Map<string, ParsedQuizQuestion[]>();
  doc.groups.forEach((g) => groupQuestionsMap.set(g.id, []));

  doc.questions.forEach((q) => {
    const arr = groupQuestionsMap.get(q.groupId) || [];
    arr.push(q);
    groupQuestionsMap.set(q.groupId, arr);

    const normTitle = normalizeForCompare(q.title);
    if (normTitle.length > 5) {
      seenTitles.set(normTitle, (seenTitles.get(normTitle) || 0) + 1);
    }
  });

  // Check group-level warnings (count mismatch vs answer key)
  doc.groups.forEach((g, gIdx) => {
    const gQuestions = groupQuestionsMap.get(g.id) || [];
    const gKeys = doc.answerKeyEntries.filter(
      (e) => e.groupIndex === gIdx || (doc.groups.length === 1 && e.groupIndex === -1)
    );
    const uniqueKeyNums = new Set(gKeys.map((k) => k.questionNumber));
    if (uniqueKeyNums.size > 0 && uniqueKeyNums.size !== gQuestions.length) {
      documentWarnings.push({
        code: 'GROUP_COUNT_MISMATCH',
        severity: 'warning',
        groupId: g.id,
        message: `Nhóm "${g.title}": nhận diện được ${gQuestions.length} câu hỏi nhưng bảng đáp án có ${uniqueKeyNums.size} đáp án.`,
      });
    }
  });

  const validatedQuestions = doc.questions.map((q) => {
    const warnings: QuestionWarning[] = [...(q.warnings || [])];
    const pushUnique = (w: QuestionWarning) => {
      if (!warnings.some((existing) => existing.code === w.code && existing.message === w.message)) {
        warnings.push(w);
      }
    };

    const isChoiceType = q.type === 'MULTIPLE_CHOICE' || q.type === 'CHECKBOX' || q.type === 'DROP_DOWN';

    // 1. Missing question text
    if (!q.title || q.title.trim().length < 3) {
      pushUnique({
        code: 'MISSING_TITLE',
        severity: 'error',
        message: 'Câu hỏi bị thiếu hoặc nội dung quá ngắn.',
      });
    }

    // 2. Missing options
    if (isChoiceType && (!q.options || q.options.length < 2)) {
      pushUnique({
        code: 'MISSING_OPTIONS',
        severity: 'error',
        message: q.options.length === 0 ? 'Câu hỏi trắc nghiệm chưa có phương án trả lời.' : 'Câu hỏi mới có 1 phương án trả lời.',
      });
    }

    // 3. Duplicate options
    if (isChoiceType && q.options.length > 1) {
      const optSeen = new Set<string>();
      let dupFound = false;
      for (const opt of q.options) {
        const n = normalizeForCompare(opt.text);
        if (!n) continue;
        if (optSeen.has(n)) {
          dupFound = true;
          break;
        }
        optSeen.add(n);
      }
      if (dupFound) {
        pushUnique({
          code: 'DUPLICATE_OPTIONS',
          severity: 'warning',
          message: 'Có phương án trả lời bị trùng lặp nội dung.',
        });
      }
    }

    // 4. Duplicate question
    const normTitle = normalizeForCompare(q.title);
    if (normTitle.length > 5 && (seenTitles.get(normTitle) || 0) > 1) {
      pushUnique({
        code: 'DUPLICATE_QUESTION',
        severity: 'warning',
        message: 'Nội dung câu hỏi có dấu hiệu trùng với một câu khác trong tài liệu.',
      });
    }

    // 5. OCR uncertain artifacts
    if (q.hasUncertainText || /\[\?\]|\uFFFD|□/.test(`${q.title} ${q.options.map((o) => o.text).join(' ')}`)) {
      pushUnique({
        code: 'OCR_UNCERTAIN',
        severity: 'warning',
        message: 'Phát hiện ký tự không rõ ràng hoặc dấu hiệu OCR cần đối chiếu lại với bản gốc.',
      });
    }

    // 6. Image or table note
    if (q.containsMediaNote) {
      pushUnique({
        code: 'HAS_IMAGE_OR_TABLE',
        severity: 'info',
        message: 'Câu hỏi có kèm ghi chú hình ảnh/bảng biểu từ tài liệu gốc. Vui lòng rà soát trước khi xuất bản.',
      });
    }

    // 7. Missing answer (only warn if graded and not excluded)
    if (isChoiceType && !q.notGraded && !q.excluded && q.answerStatus === 'missing') {
      pushUnique({
        code: 'MISSING_ANSWER',
        severity: 'warning',
        message: 'Chưa có đáp án xác thực từ tài liệu gốc. Bạn có thể bổ sung thủ công hoặc đặt không tính điểm.',
      });
    }

    // 8. Multi-answer on single-choice
    if (q.type === 'MULTIPLE_CHOICE' && q.correctAnswerIndices.length > 1) {
      pushUnique({
        code: 'MULTI_ANSWER_ON_SINGLE_CHOICE',
        severity: 'warning',
        message: 'Câu hỏi có nhiều đáp án đúng nhưng đang chọn kiểu 1 đáp án (Multiple Choice).',
      });
    }

    // 9. Low recognition confidence
    if (q.confidence < 75) {
      pushUnique({
        code: 'LOW_CONFIDENCE',
        severity: 'warning',
        message: `Độ tin cậy nhận diện thấp (${Math.round(q.confidence)}%). Khuyến nghị kiểm tra lại câu chữ.`,
      });
    }

    return {
      ...q,
      warnings,
    };
  });

  // 10. Non-continuous numbering check per group
  doc.groups.forEach((g) => {
    const gQs = validatedQuestions.filter((q) => q.groupId === g.id);
    for (let i = 1; i < gQs.length; i++) {
      const prevNum = gQs[i - 1].sourceQuestionNumber;
      const currNum = gQs[i].sourceQuestionNumber;
      if (prevNum !== null && currNum !== null && currNum !== prevNum + 1) {
        gQs[i].warnings.push({
          code: 'NUMBERING_GAP',
          severity: 'warning',
          message: `Số thứ tự câu hỏi không liên tục (${prevNum} → ${currNum}).`,
        });
      }
    }
  });

  const totalMissingAnswers = validatedQuestions.filter((q) => !q.excluded && !q.notGraded && q.answerStatus === 'missing').length;
  const totalNeedsReview = validatedQuestions.filter((q) => !q.excluded && (q.answerStatus === 'needs_review' || q.markedForReview)).length;
  const totalQuestionsWithErrors = validatedQuestions.filter((q) => !q.excluded && q.warnings.some((w) => w.severity === 'error')).length;

  if (totalQuestionsWithErrors > 0) {
    documentWarnings.unshift({
      code: 'MISSING_OPTIONS',
      severity: 'error',
      message: `Có ${totalQuestionsWithErrors} câu hỏi gặp lỗi cấu trúc nghiêm trọng (thiếu nội dung, thiếu phương án hoặc sai lệch đáp án).`,
    });
  }
  if (totalNeedsReview > 0) {
    documentWarnings.push({
      code: 'CONFLICTING_ANSWER',
      severity: 'warning',
      message: `Có ${totalNeedsReview} câu hỏi cần kiểm tra lại đáp án hoặc độ tin cậy.`,
    });
  }
  if (totalMissingAnswers > 0) {
    documentWarnings.push({
      code: 'MISSING_ANSWER',
      severity: 'warning',
      message: `Có ${totalMissingAnswers} câu hỏi chưa tìm thấy đáp án xác thực trong tài liệu gốc.`,
    });
  }

  return {
    ...doc,
    questions: validatedQuestions,
    documentWarnings,
  };
}

/**
 * Merge Gemini AI structured extraction output into our strongly typed ParsedQuizDocument schema
 * and run full integrity verification.
 */
export function buildQuizDocumentFromAiResult(
  aiPayload: any,
  meta: {
    sourceFileName?: string;
    sourceFormat: ParsedQuizDocument['sourceFormat'];
    rawSourceText?: string;
    extractionEngine?: ParsedQuizDocument['extractionEngine'];
  }
): ParsedQuizDocument {
  const rawGroups: any[] = Array.isArray(aiPayload?.groups) ? aiPayload.groups : [];
  const groups: QuizGroup[] =
    rawGroups.length > 0
      ? rawGroups.map((g, idx) => ({
          id: makeId('grp'),
          order: idx + 1,
          title: stripInlineTags(g?.title || `Phần ${idx + 1}`),
          description: g?.description ? stripInlineTags(g.description) : undefined,
          expectedAnswerCount: typeof g?.expectedAnswerCount === 'number' ? g.expectedAnswerCount : undefined,
          sourcePage: typeof g?.sourcePage === 'number' ? g.sourcePage : undefined,
        }))
      : [{ id: makeId('grp'), order: 1, title: 'Phần 1: Câu hỏi trắc nghiệm' }];

  const rawQuestions: any[] = Array.isArray(aiPayload?.questions) ? aiPayload.questions : [];
  const questions: ParsedQuizQuestion[] = rawQuestions.map((rq, idx) => {
    const gIdx =
      typeof rq?.groupIndex === 'number' && rq.groupIndex >= 0 && rq.groupIndex < groups.length
        ? rq.groupIndex
        : 0;
    const grp = groups[gIdx];
    const qTypeRaw = String(rq?.type || 'MULTIPLE_CHOICE').toUpperCase();
    const validTypes: QuizQuestionType[] = ['MULTIPLE_CHOICE', 'CHECKBOX', 'DROP_DOWN', 'TEXT', 'PARAGRAPH'];
    const type: QuizQuestionType = validTypes.includes(qTypeRaw as QuizQuestionType)
      ? (qTypeRaw as QuizQuestionType)
      : 'MULTIPLE_CHOICE';

    const rawOpts: any[] = Array.isArray(rq?.options) ? rq.options : [];
    const options: QuizOption[] = rawOpts.map((opt, oIdx) => {
      if (typeof opt === 'string') {
        const cleaned = cleanOptionText(opt);
        return {
          id: makeId('opt'),
          label: LETTERS[oIdx] || String(oIdx + 1),
          text: cleaned.text,
          markedCorrectInSource: cleaned.markedCorrect,
          confidence: 92,
        };
      }
      const lbl = String(opt?.label || LETTERS[oIdx] || String(oIdx + 1)).toUpperCase().replace(/[^A-F0-9]/g, '') || LETTERS[oIdx];
      return {
        id: makeId('opt'),
        label: lbl,
        text: stripInlineTags(String(opt?.text || '')),
        markedCorrectInSource: Boolean(opt?.markedCorrectInSource),
        confidence: typeof opt?.confidence === 'number' ? Math.max(0, Math.min(100, opt.confidence)) : 90,
      };
    });

    // Resolve verified answer labels ONLY from verified source fields (never fabricate!)
    const sourceLabels: string[] = Array.isArray(rq?.correctAnswerLabels)
      ? rq.correctAnswerLabels.map((l: any) => String(l || '').trim().toUpperCase()).filter(Boolean)
      : [];

    const correctIndices: number[] = [];
    sourceLabels.forEach((lbl) => {
      const fIdx = options.findIndex((o) => o.label.toUpperCase() === lbl);
      if (fIdx !== -1 && !correctIndices.includes(fIdx)) {
        correctIndices.push(fIdx);
      } else {
        const aIdx = LETTERS.indexOf(lbl);
        if (aIdx >= 0 && aIdx < options.length && !correctIndices.includes(aIdx)) {
          correctIndices.push(aIdx);
        }
      }
    });

    const rawStatus = String(rq?.answerStatus || '').toLowerCase();
    let answerStatus: AnswerVerificationStatus = 'missing';
    if (rawStatus === 'verified' && correctIndices.length > 0) answerStatus = 'verified';
    else if (rawStatus === 'needs_review') answerStatus = 'needs_review';
    else if (correctIndices.length > 0) answerStatus = 'verified';
    else answerStatus = 'missing';

    // Never trust AI if it claims "verified" without an answer index matching options
    if (answerStatus === 'verified' && correctIndices.length === 0) {
      answerStatus = 'needs_review';
    }

    const answerSourceRaw = String(rq?.answerSource || 'none');
    const answerSource: ParsedQuizQuestion['answerSource'] =
      answerSourceRaw === 'answer_key' || answerSourceRaw === 'inline_marker' ? answerSourceRaw : 'none';

    const correctTexts = correctIndices.map((i) => options[i]?.text).filter(Boolean);

    return {
      id: makeId('q'),
      groupId: grp.id,
      orderInGroup: idx + 1,
      globalOrder: idx + 1,
      sourceQuestionNumber:
        typeof rq?.sourceQuestionNumber === 'number' && Number.isFinite(rq.sourceQuestionNumber)
          ? rq.sourceQuestionNumber
          : null,
      title: stripInlineTags(String(rq?.title || '')),
      type,
      options,
      correctAnswerIndices: correctIndices.sort((a, b) => a - b),
      correctAnswer: correctTexts[0] || '',
      correctAnswers: correctTexts,
      explanation: rq?.explanation ? stripInlineTags(String(rq.explanation)) : undefined,
      points: typeof rq?.points === 'number' && rq.points > 0 ? Math.max(1, Math.round(rq.points)) : 1,
      required: rq?.required !== false,
      answerStatus,
      answerSource,
      answerKeyLabel: sourceLabels.join(', '),
      confidence: typeof rq?.confidence === 'number' ? Math.max(0, Math.min(100, rq.confidence)) : 88,
      optionConfidence:
        typeof rq?.optionConfidence === 'number' ? Math.max(0, Math.min(100, rq.optionConfidence)) : 88,
      answerConfidence:
        typeof rq?.answerConfidence === 'number'
          ? Math.max(0, Math.min(100, rq.answerConfidence))
          : answerStatus === 'verified'
          ? 92
          : answerStatus === 'needs_review'
          ? 50
          : 0,
      sourcePage: typeof rq?.sourcePage === 'number' ? rq.sourcePage : undefined,
      rawExtractedText: String(rq?.rawExtractedText || rq?.title || ''),
      warnings: [],
      excluded: false,
      notGraded: false,
      markedForReview: answerStatus === 'needs_review' || Boolean(rq?.hasUncertainText),
      hasUncertainText: Boolean(rq?.hasUncertainText),
      containsMediaNote: Boolean(rq?.containsMediaNote),
    };
  });

  // Recalculate orderInGroup cleanly per group
  const groupCounters = new Map<string, number>();
  questions.forEach((q) => {
    const next = (groupCounters.get(q.groupId) || 0) + 1;
    groupCounters.set(q.groupId, next);
    q.orderInGroup = next;
    if (q.sourceQuestionNumber === null) {
      q.sourceQuestionNumber = next;
    }
  });

  const rawKeyEntries: any[] = Array.isArray(aiPayload?.answerKeyEntries) ? aiPayload.answerKeyEntries : [];
  const answerKeyEntries: ParsedAnswerKeyEntry[] = rawKeyEntries
    .map((entry): ParsedAnswerKeyEntry | null => {
      const gIdx =
        typeof entry?.groupIndex === 'number' && entry.groupIndex >= 0 && entry.groupIndex < groups.length
          ? entry.groupIndex
          : -1;
      const labels: string[] = Array.isArray(entry?.answerLabels)
        ? entry.answerLabels.map((l: any) => String(l || '').trim().toUpperCase()).filter((l: string) => /^[A-F]$/.test(l))
        : [];
      const qNum = typeof entry?.questionNumber === 'number' ? entry.questionNumber : parseInt(String(entry?.questionNumber), 10);
      if (!Number.isFinite(qNum) || labels.length === 0) return null;
      return {
        groupIndex: gIdx,
        groupTitle: gIdx >= 0 ? groups[gIdx]?.title : entry?.groupTitle,
        questionNumber: qNum,
        answerLabels: Array.from(new Set(labels)),
        rawText: String(entry?.rawText || `${qNum}${labels.join(',')}`),
        sourcePage: typeof entry?.sourcePage === 'number' ? entry.sourcePage : undefined,
        ambiguous: Boolean(entry?.ambiguous),
      };
    })
    .filter((x): x is ParsedAnswerKeyEntry => x !== null);

  const doc: ParsedQuizDocument = {
    id: makeId('doc'),
    title: stripInlineTags(String(aiPayload?.title || meta.sourceFileName?.replace(/\.[^.]+$/, '') || 'Biểu mẫu trắc nghiệm mới')),
    description: String(aiPayload?.description || '').trim(),
    sourceFileName: meta.sourceFileName,
    sourceFormat: meta.sourceFormat,
    extractionEngine: meta.extractionEngine || 'gemini_ai',
    totalPages: typeof aiPayload?.totalPages === 'number' ? aiPayload.totalPages : undefined,
    groups,
    questions,
    answerKeyEntries,
    documentWarnings: [],
    rawSourceText: meta.rawSourceText,
    processedAt: new Date().toISOString(),
  };

  return applyAnswerKeysAndValidate(doc);
}

/**
 * Helper: convert index list + options to a clean display label string like "A, C".
 */
export function getCorrectAnswerLabels(q: ParsedQuizQuestion): string {
  if (!q.correctAnswerIndices || q.correctAnswerIndices.length === 0) return '';
  return q.correctAnswerIndices
    .map((i) => q.options[i]?.label || LETTERS[i] || '')
    .filter(Boolean)
    .join(', ');
}
