/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export type SupportedDocumentFormat = 'docx' | 'doc' | 'pdf' | 'image' | 'unknown';

export interface ExtractedDocxResult {
  structuredText: string;
  plainText: string;
  html: string;
  imageCount: number;
  tableCount: number;
  pageBreakCount: number;
  hasFormattingMarkers: boolean;
}

export const MAX_UPLOAD_SIZE_BYTES = 20 * 1024 * 1024; // 20 MB

export function detectDocumentFormat(file: File): {
  format: SupportedDocumentFormat;
  mimeType: string;
} {
  const lowerName = (file.name || '').toLowerCase();
  const mime = (file.type || '').toLowerCase();

  if (
    lowerName.endsWith('.docx') ||
    mime === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ) {
    return {
      format: 'docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    };
  }

  if (lowerName.endsWith('.doc') || mime === 'application/msword') {
    return { format: 'doc', mimeType: 'application/msword' };
  }

  if (lowerName.endsWith('.pdf') || mime === 'application/pdf') {
    return { format: 'pdf', mimeType: 'application/pdf' };
  }

  if (
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.webp') ||
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/webp'
  ) {
    let normalizedMime = mime;
    if (!normalizedMime || !normalizedMime.startsWith('image/')) {
      if (lowerName.endsWith('.png')) normalizedMime = 'image/png';
      else if (lowerName.endsWith('.webp')) normalizedMime = 'image/webp';
      else normalizedMime = 'image/jpeg';
    }
    return { format: 'image', mimeType: normalizedMime };
  }

  return { format: 'unknown', mimeType: mime || 'application/octet-stream' };
}

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, Array.from(chunk));
  }
  return btoa(binary);
}

export async function fileToBase64(file: File): Promise<string> {
  const buffer = await file.arrayBuffer();
  return arrayBufferToBase64(buffer);
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, num) => {
      const code = parseInt(num, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

/**
 * Convert Mammoth HTML output to clean, structure-preserving lines:
 * - Preserves table rows as pipe-delimited lines so answer-key tables are intact
 * - Preserves bold (<strong>/<b>) and underline (<u>) markers for inline correct-answer detection
 * - Preserves inline image indicators and page-break hints
 */
export function mammothHtmlToStructuredText(html: string): {
  text: string;
  imageCount: number;
  tableCount: number;
  pageBreakCount: number;
  hasFormattingMarkers: boolean;
} {
  let imageCount = 0;
  let tableCount = 0;
  let pageBreakCount = 0;
  let working = html;

  // Detect images before stripping tags
  working = working.replace(/<img\b[^>]*>/gi, (match) => {
    imageCount += 1;
    const altMatch = match.match(/alt="([^"]*)"/i);
    const alt = altMatch?.[1]?.trim();
    return alt ? ` [Hình ảnh: ${alt}] ` : ` [Hình ảnh #${imageCount}] `;
  });

  // Preserve tables row-by-row with pipe delimiters so answer-key tables stay machine-readable
  working = working.replace(/<table\b[^>]*>([\s\S]*?)<\/table>/gi, (_, tableInner) => {
    tableCount += 1;
    const rows: string[] = [];
    const rowMatches = tableInner.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi);
    for (const rMatch of rowMatches) {
      const cells: string[] = [];
      const cellMatches = rMatch[1].matchAll(/<(?:td|th)\b[^>]*>([\s\S]*?)<\/(?:td|th)>/gi);
      for (const cMatch of cellMatches) {
        const cleanedCell = decodeHtmlEntities(
          cMatch[1]
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<\/p>\s*<p[^>]*>/gi, ' ')
            .replace(/<(?!\/?(?:strong|b|u)\b)[^>]+>/gi, '')
            .replace(/\s+/g, ' ')
            .trim()
        );
        cells.push(cleanedCell);
      }
      if (cells.some((c) => c.length > 0)) {
        rows.push(`| ${cells.join(' | ')} |`);
      }
    }
    return rows.length > 0 ? `\n[[TABLE_START]]\n${rows.join('\n')}\n[[TABLE_END]]\n` : '\n';
  });

  // Preserve page break markers if present
  working = working.replace(/\[\[PAGE_BREAK\]\]/g, () => {
    pageBreakCount += 1;
    return '\n[[PAGE_BREAK]]\n';
  });

  // Convert semantic block tags to newlines
  working = working.replace(/<\/(p|div|h1|h2|h3|h4|h5|h6|li|tr|dd|dt)>/gi, '\n');
  working = working.replace(/<(br|hr)\s*\/?>/gi, '\n');
  working = working.replace(/<(p|div|h1|h2|h3|h4|h5|h6|li|tr|dd|dt)[^>]*>/gi, '');

  // Keep only bold & underline markers so inline correct answer markers remain detectable
  working = working.replace(/<(?!\/?(?:strong|b|u)\b)[^>]+>/gi, '');

  // Normalize tag casing
  working = working
    .replace(/<\/?strong>/gi, (m) => (m.startsWith('</') ? '</b>' : '<b>'))
    .replace(/<\/?b>/gi, (m) => (m.startsWith('</') ? '</b>' : '<b>'))
    .replace(/<\/?u>/gi, (m) => (m.startsWith('</') ? '</u>' : '<u>'));

  // Remove empty tags like <b></b> or <u> </u>
  working = working.replace(/<b>\s*<\/b>/g, '').replace(/<u>\s*<\/u>/g, '');

  const decoded = decodeHtmlEntities(working);
  const lines = decoded
    .split(/\r?\n/)
    .map((line) => line.replace(/[ \t\u00A0]+/g, ' ').trim())
    .filter((line) => line.length > 0);

  const hasFormattingMarkers = /<\/?(?:b|u)>/.test(decoded);

  return {
    text: lines.join('\n'),
    imageCount,
    tableCount,
    pageBreakCount,
    hasFormattingMarkers,
  };
}

/**
 * Extract rich structure from a .docx file using Mammoth in the browser.
 * Preserves underline/bold tags, tables, Vietnamese Unicode, and inline image indicators.
 */
export async function extractRichDocx(file: File): Promise<ExtractedDocxResult> {
  const mammothModule = await import('mammoth');
  const mammoth = mammothModule.default || mammothModule;
  const arrayBuffer = await file.arrayBuffer();

  try {
    const htmlResult = await mammoth.convertToHtml(
      { arrayBuffer },
      {
        styleMap: [
          "u => u",
          "b => strong",
          "p[style-name='Heading 1'] => h1:fresh",
          "p[style-name='Heading 2'] => h2:fresh",
          "p[style-name='Heading 3'] => h3:fresh",
        ],
      }
    );

    const plainResult = await mammoth.extractRawText({ arrayBuffer });
    const converted = mammothHtmlToStructuredText(htmlResult.value || '');

    return {
      structuredText: converted.text || (plainResult.value || '').trim(),
      plainText: (plainResult.value || '').trim(),
      html: htmlResult.value || '',
      imageCount: converted.imageCount,
      tableCount: converted.tableCount,
      pageBreakCount: converted.pageBreakCount,
      hasFormattingMarkers: converted.hasFormattingMarkers,
    };
  } catch (err) {
    // Fallback to raw text extraction if HTML conversion fails on unusual XML
    const plainResult = await mammoth.extractRawText({ arrayBuffer });
    const plainText = (plainResult.value || '').trim();
    return {
      structuredText: plainText,
      plainText,
      html: '',
      imageCount: 0,
      tableCount: 0,
      pageBreakCount: 0,
      hasFormattingMarkers: false,
    };
  }
}
