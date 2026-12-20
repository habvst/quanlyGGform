/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  Footer,
  Header,
  HeadingLevel,
  ImageRun,
  Packer,
  PageBreak,
  PageNumber,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from 'docx';
import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import {
  AiHospitalAnalysisResult,
  HospitalAnalyticsResult,
  HospitalChartId,
  HospitalReportConfig,
} from './hospitalAnalyticsTypes';
import { renderFallbackChartPng } from './chartExport';

type AnalyticsSummary = Omit<HospitalAnalyticsResult, 'validResponses' | 'redactedTextSamples'>;

function base64DataUrlToUint8Array(dataUrl: string): Uint8Array {
  const parts = dataUrl.split(',');
  const binary = atob(parts[1] || '');
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function safeFileSlug(title: string): string {
  return (title || 'bao-cao-benh-vien')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60) || 'bao_cao_benh_vien';
}

function formatNum(val: number | null | undefined, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Chưa có dữ liệu';
  return `${Number(val.toFixed(1))}${suffix}`;
}

function todayVnString(): string {
  return new Date().toLocaleDateString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

function resolveChartImages(
  includedCharts: HospitalChartId[],
  analytics: AnalyticsSummary,
  capturedChartPngs?: Partial<Record<HospitalChartId, string>>
): Array<{ id: HospitalChartId; title: string; dataUrl: string }> {
  const out: Array<{ id: HospitalChartId; title: string; dataUrl: string }> = [];
  includedCharts.forEach((id) => {
    const captured = capturedChartPngs?.[id];
    const generated = renderFallbackChartPng(id, analytics);
    if (captured) {
      out.push({ id, title: generated?.title || id, dataUrl: captured });
    } else if (generated) {
      out.push({ id, title: generated.title, dataUrl: generated.dataUrl });
    }
  });
  return out;
}

// =========================================================================
// 1. MICROSOFT WORD (.DOCX) EXPORTER — Times New Roman, Vietnamese Unicode
// =========================================================================

const TNR = 'Times New Roman';

function docxPara(
  text: string,
  opts?: {
    bold?: boolean;
    italics?: boolean;
    size?: number;
    color?: string;
    align?: (typeof AlignmentType)[keyof typeof AlignmentType];
    spaceAfter?: number;
    spaceBefore?: number;
    bullet?: boolean;
  }
): Paragraph {
  return new Paragraph({
    alignment: opts?.align ?? AlignmentType.LEFT,
    spacing: { after: opts?.spaceAfter ?? 120, before: opts?.spaceBefore ?? 0, line: 280 },
    bullet: opts?.bullet ? { level: 0 } : undefined,
    children: [
      new TextRun({
        text: text || '',
        font: TNR,
        size: (opts?.size ?? 13) * 2,
        bold: opts?.bold,
        italics: opts?.italics,
        color: opts?.color ?? '172B3A',
      }),
    ],
  });
}

function docxHeading(text: string): Paragraph {
  return new Paragraph({
    heading: HeadingLevel.HEADING_1,
    spacing: { before: 260, after: 140 },
    border: {
      bottom: { color: '0F766E', space: 4, style: BorderStyle.SINGLE, size: 10 },
    },
    children: [
      new TextRun({
        text,
        font: TNR,
        size: 14 * 2,
        bold: true,
        color: '0F766E',
      }),
    ],
  });
}

function docxTable(headers: string[], rows: string[][]): Table {
  const headerCells = headers.map(
    (h) =>
      new TableCell({
        shading: { fill: '0F766E', type: ShadingType.CLEAR },
        margins: { top: 90, bottom: 90, left: 100, right: 100 },
        children: [
          new Paragraph({
            alignment: AlignmentType.LEFT,
            children: [
              new TextRun({ text: h, font: TNR, size: 11 * 2, bold: true, color: 'FFFFFF' }),
            ],
          }),
        ],
      })
  );

  const bodyRows = (rows.length > 0 ? rows : [headers.map(() => '—')]).map(
    (r, rIdx) =>
      new TableRow({
        children: r.map(
          (cell) =>
            new TableCell({
              shading: rIdx % 2 === 1 ? { fill: 'F8FAFC', type: ShadingType.CLEAR } : undefined,
              margins: { top: 70, bottom: 70, left: 100, right: 100 },
              children: [
                new Paragraph({
                  children: [new TextRun({ text: String(cell ?? ''), font: TNR, size: 11 * 2, color: '172B3A' })],
                }),
              ],
            })
        ),
      })
  );

  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [new TableRow({ children: headerCells, tableHeader: true }), ...bodyRows],
  });
}

export async function exportHospitalReportDocx(params: {
  reportConfig: HospitalReportConfig;
  analytics: AnalyticsSummary;
  aiAnalysis: AiHospitalAnalysisResult;
  includedCharts: HospitalChartId[];
  capturedChartPngs?: Partial<Record<HospitalChartId, string>>;
}) {
  const { reportConfig, analytics, aiAnalysis, includedCharts, capturedChartPngs } = params;
  const chartImages = resolveChartImages(includedCharts, analytics, capturedChartPngs);
  const dateStr = todayVnString();

  const coverChildren: Paragraph[] = [];

  if (reportConfig.includeNationalHeader) {
    coverChildren.push(
      docxPara('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', {
        bold: true,
        size: 13,
        align: AlignmentType.CENTER,
        spaceAfter: 40,
      }),
      docxPara('Độc lập - Tự do - Hạnh phúc', {
        bold: true,
        size: 13,
        align: AlignmentType.CENTER,
        spaceAfter: 240,
      })
    );
  }

  coverChildren.push(
    docxPara(reportConfig.parentOrganization || '', {
      size: 13,
      align: AlignmentType.CENTER,
      spaceAfter: 40,
    }),
    docxPara((reportConfig.hospitalName || 'TÊN BỆNH VIỆN (CHƯA CẤU HÌNH)').toUpperCase(), {
      bold: true,
      size: 16,
      color: '0F766E',
      align: AlignmentType.CENTER,
      spaceAfter: 60,
    }),
    docxPara(reportConfig.departmentName || 'Phòng Quản lý Chất lượng', {
      italics: true,
      size: 13,
      align: AlignmentType.CENTER,
      spaceAfter: 900,
    }),
    docxPara((reportConfig.reportTitle || 'BÁO CÁO PHÂN TÍCH VÀ ĐÁNH GIÁ CHẤT LƯỢNG HOẠT ĐỘNG BỆNH VIỆN').toUpperCase(), {
      bold: true,
      size: 20,
      color: '101B2D',
      align: AlignmentType.CENTER,
      spaceAfter: 180,
    }),
    docxPara(`Kỳ báo cáo: ${analytics.filter.dateRange.label}`, {
      bold: true,
      size: 14,
      align: AlignmentType.CENTER,
      spaceAfter: 100,
    }),
    docxPara(`Số hiệu: ${reportConfig.reportCode || 'BC-QLCL'} | Ngày lập: ${dateStr}`, {
      size: 12,
      color: '64748B',
      align: AlignmentType.CENTER,
      spaceAfter: 1400,
    }),
    docxPara(`Người lập báo cáo: ${reportConfig.preparedBy || '................................'}`, {
      size: 13,
      align: AlignmentType.CENTER,
      spaceAfter: 80,
    }),
    docxPara(`${reportConfig.locationName || '................'}, ngày ${dateStr}`, {
      italics: true,
      size: 13,
      align: AlignmentType.CENTER,
      spaceAfter: 0,
    }),
    new Paragraph({ children: [new PageBreak()] })
  );

  // TOC Outline
  const bodyChildren: Array<Paragraph | Table> = [
    docxHeading('MỤC LỤC'),
    docxPara('PHẦN 1. Thông tin chung', { spaceAfter: 60 }),
    docxPara('PHẦN 2. Tóm tắt điều hành', { spaceAfter: 60 }),
    docxPara('PHẦN 3. Kết quả thu thập dữ liệu', { spaceAfter: 60 }),
    docxPara('PHẦN 4. Phân tích kết quả đánh giá', { spaceAfter: 60 }),
    docxPara('PHẦN 5. So sánh và đánh giá xu hướng', { spaceAfter: 60 }),
    docxPara('PHẦN 6. Phân tích ý kiến và phản hồi', { spaceAfter: 60 }),
    docxPara('PHẦN 7. Đánh giá tổng hợp của AI', { spaceAfter: 60 }),
    docxPara('PHẦN 8. Kiến nghị và kế hoạch cải tiến', { spaceAfter: 60 }),
    docxPara('PHẦN 9. Kết luận', { spaceAfter: 60 }),
    docxPara('PHẦN 10. Phụ lục số liệu và phương pháp tính toán', { spaceAfter: 180 }),

    // PART 1
    docxHeading('PHẦN 1. THÔNG TIN CHUNG'),
    docxTable(
      ['Hạng mục', 'Nội dung'],
      [
        ['Tên bệnh viện', reportConfig.hospitalName || 'Chưa cấu hình'],
        ['Cơ quan chủ quản', reportConfig.parentOrganization || '—'],
        ['Bộ phận lập báo cáo', reportConfig.departmentName || '—'],
        ['Tên báo cáo', reportConfig.reportTitle],
        ['Kỳ báo cáo (Asia/Ho_Chi_Minh)', analytics.filter.dateRange.label],
        ['Ngày lập báo cáo', dateStr],
        ['Số lượng biểu mẫu phân tích', `${analytics.totalFormsSelected} biểu mẫu (${analytics.formsWithDataCount} có dữ liệu)`],
        ['Tổng phản hồi hợp lệ', `${analytics.validResponseCount} phản hồi (loại ngoài kỳ: ${analytics.excludedOutOfRangeCount}, ngày lỗi: ${analytics.excludedInvalidDateCount})`],
      ]
    ),

    // PART 2
    docxHeading('PHẦN 2. TÓM TẮT ĐIỀU HÀNH'),
    docxPara(aiAnalysis.executiveSummary.overview),
    docxPara('Điểm nổi bật:', { bold: true, spaceAfter: 40 }),
    ...aiAnalysis.executiveSummary.highlights.map((h) => docxPara(h, { bullet: true, spaceAfter: 40 })),
    docxPara('Hạn chế chính:', { bold: true, spaceBefore: 80, spaceAfter: 40 }),
    ...aiAnalysis.executiveSummary.limitations.map((l) => docxPara(l, { bullet: true, spaceAfter: 40 })),
    docxPara('Nội dung cần lãnh đạo quan tâm:', { bold: true, spaceBefore: 80, spaceAfter: 40 }),
    ...aiAnalysis.executiveSummary.leadershipAttention.map((l) => docxPara(l, { bullet: true, spaceAfter: 40 })),

    // PART 3
    docxHeading('PHẦN 3. KẾT QUẢ THU THẬP DỮ LIỆU'),
    docxTable(
      ['Chỉ tiêu thu thập', 'Giá trị'],
      [
        ['Tổng số biểu mẫu đã chọn', String(analytics.totalFormsSelected)],
        ['Số biểu mẫu có dữ liệu trong kỳ', String(analytics.formsWithDataCount)],
        ['Tổng phản hồi thô trước lọc', String(analytics.totalRawResponses)],
        ['Phản hồi trùng lặp đã loại', String(analytics.duplicateRemovedCount)],
        ['Phản hồi hợp lệ trong kỳ', String(analytics.validResponseCount)],
        ['Phản hồi ngoài khoảng thời gian', String(analytics.excludedOutOfRangeCount)],
        ['Tỷ lệ hoàn thành trung bình', `${analytics.avgCompletionRate}%`],
        ['Phản hồi chưa xác định khoa/phòng', String(analytics.unknownDepartmentCount)],
      ]
    ),
    ...(analytics.dataQualityWarnings.length > 0
      ? [
          docxPara('Lưu ý về chất lượng dữ liệu:', { bold: true, spaceBefore: 100, spaceAfter: 40 }),
          ...analytics.dataQualityWarnings.map((w) => docxPara(`[${w.severity.toUpperCase()}] ${w.message}`, { bullet: true, spaceAfter: 40 })),
        ]
      : []),

    // PART 4
    docxHeading('PHẦN 4. PHÂN TÍCH KẾT QUẢ ĐÁNH GIÁ'),
    docxPara('4.1. Kết quả theo từng biểu mẫu', { bold: true, spaceAfter: 60 }),
    docxTable(
      ['Biểu mẫu', 'Hợp lệ / Tổng', 'Hoàn thành', 'Điểm TB', 'Tỷ lệ đạt', 'Hài lòng'],
      analytics.forms.map((f) => [
        f.formTitle,
        `${f.validInRange} / ${f.totalResponses}`,
        `${f.avgCompletionRate}%`,
        f.avgScore !== null ? `${f.avgScore} (${f.scaleLabel || ''})` : '—',
        formatNum(f.passRate, '%'),
        formatNum(f.satisfactionRate, '%'),
      ])
    ),
    docxPara('4.2. Kết quả theo khoa/phòng', { bold: true, spaceBefore: 140, spaceAfter: 60 }),
    docxTable(
      ['Khoa/Phòng', 'Phản hồi', 'Tỷ trọng', 'Điểm TB (/100)', 'Tỷ lệ đạt', 'Hạn chế ghi nhận'],
      analytics.departments.map((d) => [
        d.department,
        String(d.responseCount),
        `${d.sharePercent}%`,
        formatNum(d.avgScore100),
        formatNum(d.passRate, '%'),
        d.weakCriteria.join('; ') || '—',
      ])
    ),
    ...(reportConfig.allowEmployeeBreakdown && analytics.employees.length > 0
      ? [
          docxPara('4.3. Kết quả theo nhân viên được đánh giá', { bold: true, spaceBefore: 140, spaceAfter: 60 }),
          docxTable(
            ['Nhân viên', 'Khoa/Phòng', 'Số lượt', 'Điểm TB (/100)', 'Tỷ lệ đạt'],
            analytics.employees.slice(0, 30).map((e) => [
              e.name,
              e.departments.join(', '),
              String(e.responseCount),
              formatNum(e.avgScore100),
              formatNum(e.passRate, '%'),
            ])
          ),
        ]
      : []),

    // PART 5
    docxHeading('PHẦN 5. SO SÁNH VÀ ĐÁNH GIÁ XU HƯỚNG'),
    docxPara(`Kỳ so sánh: ${analytics.previousRange.label} so với ${analytics.filter.dateRange.label}`, { italics: true }),
    docxTable(
      ['Chỉ số', 'Kỳ trước', 'Kỳ hiện tại', 'Chênh lệch', 'Tỷ lệ %', 'Nhận xét'],
      analytics.periodComparisons.map((m) => [
        m.label,
        formatNum(m.previousValue, ` ${m.unit}`),
        formatNum(m.currentValue, ` ${m.unit}`),
        m.absoluteDelta !== null ? `${m.absoluteDelta > 0 ? '+' : ''}${m.absoluteDelta}` : '—',
        m.percentChange !== null ? `${m.percentChange > 0 ? '+' : ''}${m.percentChange}%` : 'K/XĐ',
        m.statusNote,
      ])
    ),
    docxPara(`Xu hướng chung: ${analytics.trendSummaryNote}`, { spaceBefore: 100 }),
    docxPara(aiAnalysis.overallAssessment.periodComparisonComment),

    // PART 6
    docxHeading('PHẦN 6. PHÂN TÍCH Ý KIẾN VÀ PHẢN HỒI TỰ DO'),
    docxPara(aiAnalysis.qualitativeSynthesis.dataLimitationNote || '', { italics: true }),
    docxPara('Ý kiến tích cực:', { bold: true, spaceAfter: 40 }),
    ...(aiAnalysis.qualitativeSynthesis.positiveFeedback.length > 0
      ? aiAnalysis.qualitativeSynthesis.positiveFeedback.map((x) => docxPara(x, { bullet: true, spaceAfter: 40 }))
      : [docxPara('Không ghi nhận ý kiến tích cực cụ thể trong mẫu.', { italics: true })]),
    docxPara('Vấn đề tồn tại / hạn chế phản ánh:', { bold: true, spaceBefore: 80, spaceAfter: 40 }),
    ...(aiAnalysis.qualitativeSynthesis.negativeFeedback.length > 0
      ? aiAnalysis.qualitativeSynthesis.negativeFeedback.map((x) => docxPara(x, { bullet: true, spaceAfter: 40 }))
      : [docxPara('Chưa ghi nhận phản ánh hạn chế nổi bật.', { italics: true })]),
    docxPara('Kiến nghị từ phản hồi:', { bold: true, spaceBefore: 80, spaceAfter: 40 }),
    ...(aiAnalysis.qualitativeSynthesis.suggestions.length > 0
      ? aiAnalysis.qualitativeSynthesis.suggestions.map((x) => docxPara(x, { bullet: true, spaceAfter: 40 }))
      : [docxPara('Không có kiến nghị tự do trong kỳ.', { italics: true })]),

    // PART 7
    docxHeading('PHẦN 7. ĐÁNH GIÁ CHUYÊN SÂU CỦA AI'),
    docxPara(aiAnalysis.overallAssessment.summary),
    ...aiAnalysis.criteriaAssessments.flatMap((c) => [
      docxPara(`${c.criteriaName} — ${c.scoreSummary}`, { bold: true, spaceBefore: 80, spaceAfter: 40 }),
      docxPara(c.performanceComment, { spaceAfter: 40 }),
    ]),
    ...(aiAnalysis.anomalies.length > 0
      ? [
          docxPara('Các dấu hiệu bất thường cần xác minh thực tế:', { bold: true, spaceBefore: 100, spaceAfter: 40 }),
          ...aiAnalysis.anomalies.map((a) =>
            docxPara(`[${a.severity}] ${a.title}: ${a.evidence} (${a.verificationNote})`, { bullet: true, spaceAfter: 40 })
          ),
        ]
      : []),

    // PART 8
    docxHeading('PHẦN 8. KIẾN NGHỊ VÀ KẾ HOẠCH CẢI TIẾN'),
    docxPara('Ghi chú: Đơn vị phụ trách và thời hạn dưới đây là đề xuất tham khảo để Ban Giám đốc xem xét quyết định.', { italics: true, size: 11 }),
    docxTable(
      ['Ưu tiên', 'Vấn đề', 'Bằng chứng dữ liệu', 'Giải pháp đề xuất', 'Đơn vị gợi ý', 'Chỉ số theo dõi', 'Thời hạn gợi ý'],
      aiAnalysis.improvementPlans.map((p) => [
        p.priority,
        p.issue,
        p.evidence,
        p.proposedSolution,
        p.suggestedUnit,
        p.trackingMetric,
        p.suggestedTimeline,
      ])
    ),

    // PART 9
    docxHeading('PHẦN 9. KẾT LUẬN'),
    docxPara(aiAnalysis.conclusion),
    ...(aiAnalysis.manualNotes ? [docxPara(`Bổ sung của người lập báo cáo: ${aiAnalysis.manualNotes}`, { italics: true })] : []),

    // Signature Block
    docxTable(
      ['NGƯỜI LẬP BÁO CÁO', reportConfig.signerTitle || 'BAN GIÁM ĐỐC / LÃNH ĐẠO PHÊ DUYỆT'],
      [
        ['\n\n\n\n', '\n\n\n\n'],
        [reportConfig.preparedBy || '(Ký và ghi rõ họ tên)', reportConfig.signerName || '(Ký, đóng dấu và ghi rõ họ tên)'],
      ]
    ),

    // PART 10
    new Paragraph({ children: [new PageBreak()] }),
    docxHeading('PHẦN 10. PHỤ LỤC BIỂU ĐỒ & PHƯƠNG PHÁP TÍNH TOÁN'),
    docxPara('Phương pháp tính toán: Lớp 1 tính toán định lượng chính xác bằng chương trình theo múi giờ Asia/Ho_Chi_Minh; Lớp 2 sử dụng Gemini AI để tổng hợp nhận định từ số liệu đã xác minh và phản hồi tự do đã ẩn thông tin cá nhân.'),
    docxPara('Công thức thay đổi giữa hai kỳ: (Kỳ hiện tại − Kỳ trước) / Kỳ trước × 100%. Trường hợp kỳ trước = 0 không tính phần trăm.'),
    ...(analytics.ineligibleFields.length > 0
      ? [
          docxPara('Các trường dữ liệu không đưa vào chấm điểm định lượng:', { bold: true, spaceBefore: 80, spaceAfter: 40 }),
          ...analytics.ineligibleFields.slice(0, 15).map((f) => docxPara(f, { bullet: true, size: 11, spaceAfter: 30 })),
        ]
      : []),
  ];

  // Embed selected charts
  chartImages.forEach((img) => {
    bodyChildren.push(
      docxPara(img.title, { bold: true, spaceBefore: 160, spaceAfter: 60 }),
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { after: 160 },
        children: [
          new ImageRun({
            data: base64DataUrlToUint8Array(img.dataUrl),
            transformation: { width: 580, height: 270 },
            type: 'png',
          }),
        ],
      })
    );
  });

  const doc = new Document({
    sections: [
      {
        properties: { page: { margin: { top: 1000, right: 1000, bottom: 1000, left: 1100 } } },
        children: coverChildren,
      },
      {
        properties: { page: { margin: { top: 1000, right: 900, bottom: 1000, left: 1100 } } },
        headers: {
          default: new Header({
            children: [
              docxPara(`${reportConfig.hospitalName || 'MEDFORM OS'} — ${reportConfig.reportTitle}`, {
                size: 10,
                color: '64748B',
                align: AlignmentType.RIGHT,
                spaceAfter: 0,
              }),
            ],
          }),
        },
        footers: {
          default: new Footer({
            children: [
              new Paragraph({
                alignment: AlignmentType.CENTER,
                children: [
                  new TextRun({ text: 'Trang ', font: TNR, size: 20, color: '64748B' }),
                  new TextRun({ children: [PageNumber.CURRENT], font: TNR, size: 20, color: '64748B' }),
                  new TextRun({ text: ' / ', font: TNR, size: 20, color: '64748B' }),
                  new TextRun({ children: [PageNumber.TOTAL_PAGES], font: TNR, size: 20, color: '64748B' }),
                ],
              }),
            ],
          }),
        },
        children: bodyChildren,
      },
    ],
  });

  const blob = await Packer.toBlob(doc);
  downloadBlob(blob, `${safeFileSlug(reportConfig.reportTitle)}.docx`);
}

// =========================================================================
// 2. VIETNAMESE-SAFE PDF EXPORTER (Canvas 2D Times New Roman + jsPDF)
// Works cleanly inside iframes without window.open and preserves all diacritics!
// =========================================================================

export async function exportHospitalReportPdf(params: {
  reportConfig: HospitalReportConfig;
  analytics: AnalyticsSummary;
  aiAnalysis: AiHospitalAnalysisResult;
  includedCharts: HospitalChartId[];
  capturedChartPngs?: Partial<Record<HospitalChartId, string>>;
}) {
  const { reportConfig, analytics, aiAnalysis, includedCharts, capturedChartPngs } = params;
  const chartImages = resolveChartImages(includedCharts, analytics, capturedChartPngs);
  const dateStr = todayVnString();

  // A4 at 150 DPI for crisp Vietnamese text & compact file size
  const pageW = 1240;
  const pageH = 1754;
  const marginX = 86;
  const marginTop = 90;
  const marginBottom = 86;
  const maxContentW = pageW - marginX * 2;
  const fontFamily = '"Times New Roman", "Liberation Serif", Georgia, serif';

  const pages: HTMLCanvasElement[] = [];
  let canvas = document.createElement('canvas');
  canvas.width = pageW;
  canvas.height = pageH;
  let ctx = canvas.getContext('2d')!;
  let cursorY = marginTop;

  const initPage = () => {
    canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, pageW, pageH);
    cursorY = marginTop;
    pages.push(canvas);
  };

  const ensureSpace = (needed: number) => {
    if (cursorY + needed > pageH - marginBottom) {
      initPage();
    }
  };

  const wrapLines = (text: string, maxW: number, font: string): string[] => {
    ctx.font = font;
    const paragraphs = String(text || '').split(/\r?\n/);
    const lines: string[] = [];
    for (const para of paragraphs) {
      const words = para.split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        lines.push('');
        continue;
      }
      let current = words[0];
      for (let i = 1; i < words.length; i++) {
        const test = `${current} ${words[i]}`;
        if (ctx.measureText(test).width <= maxW) {
          current = test;
        } else {
          lines.push(current);
          current = words[i];
        }
      }
      lines.push(current);
    }
    return lines;
  };

  const drawText = (
    text: string,
    opts?: { size?: number; bold?: boolean; italic?: boolean; color?: string; align?: 'left' | 'center'; indent?: number; spaceAfter?: number }
  ) => {
    const size = opts?.size ?? 23;
    const lineH = Math.round(size * 1.48);
    const font = `${opts?.italic ? 'italic ' : ''}${opts?.bold ? 'bold ' : ''}${size}px ${fontFamily}`;
    const indent = opts?.indent ?? 0;
    const lines = wrapLines(text, maxContentW - indent, font);
    ctx.font = font;
    ctx.fillStyle = opts?.color ?? '#172B3A';
    ctx.textAlign = opts?.align ?? 'left';
    for (const line of lines) {
      ensureSpace(lineH);
      const x = opts?.align === 'center' ? pageW / 2 : marginX + indent;
      ctx.fillText(line, x, cursorY + size);
      cursorY += lineH;
    }
    cursorY += opts?.spaceAfter ?? 10;
    ctx.textAlign = 'left';
  };

  const drawSectionHeading = (title: string) => {
    ensureSpace(70);
    cursorY += 16;
    drawText(title, { size: 26, bold: true, color: '#0F766E', spaceAfter: 4 });
    ctx.strokeStyle = '#0F766E';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(marginX, cursorY - 2);
    ctx.lineTo(pageW - marginX, cursorY - 2);
    ctx.stroke();
    cursorY += 14;
  };

  const drawTable = (headers: string[], rows: string[][], colRatios?: number[]) => {
    const total = colRatios ? colRatios.reduce((s, r) => s + r, 0) : headers.length;
    const colWidths = headers.map((_, i) =>
      Math.floor((maxContentW * (colRatios ? colRatios[i] : 1)) / total)
    );
    const font = `18px ${fontFamily}`;
    const headerFont = `bold 18px ${fontFamily}`;
    const padX = 10;
    const padY = 9;
    const lineH = 26;

    const renderRow = (cells: string[], isHeader: boolean, rowIdx: number) => {
      const f = isHeader ? headerFont : font;
      const wrapped = cells.map((c, ci) => wrapLines(String(c ?? ''), colWidths[ci] - padX * 2, f));
      const maxLines = Math.max(1, ...wrapped.map((w) => w.length));
      const rowH = maxLines * lineH + padY * 2;
      ensureSpace(rowH);

      let x = marginX;
      cells.forEach((_, ci) => {
        ctx.fillStyle = isHeader ? '#0F766E' : rowIdx % 2 === 1 ? '#F8FAFC' : '#FFFFFF';
        ctx.fillRect(x, cursorY, colWidths[ci], rowH);
        ctx.strokeStyle = '#CBD5E1';
        ctx.lineWidth = 1;
        ctx.strokeRect(x, cursorY, colWidths[ci], rowH);

        ctx.fillStyle = isHeader ? '#FFFFFF' : '#172B3A';
        ctx.font = f;
        wrapped[ci].forEach((ln, li) => {
          ctx.fillText(ln, x + padX, cursorY + padY + 18 + li * lineH);
        });
        x += colWidths[ci];
      });
      cursorY += rowH;
    };

    renderRow(headers, true, 0);
    (rows.length > 0 ? rows : [headers.map(() => '—')]).forEach((r, idx) => renderRow(r, false, idx));
    cursorY += 18;
  };

  // --- Cover Page ---
  initPage();
  cursorY = 180;
  if (reportConfig.includeNationalHeader) {
    drawText('CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM', { size: 24, bold: true, align: 'center', spaceAfter: 6 });
    drawText('Độc lập - Tự do - Hạnh phúc', { size: 24, bold: true, align: 'center', spaceAfter: 44 });
  }
  if (reportConfig.parentOrganization) {
    drawText(reportConfig.parentOrganization, { size: 24, align: 'center', spaceAfter: 6 });
  }
  drawText((reportConfig.hospitalName || 'TÊN BỆNH VIỆN (CHƯA CẤU HÌNH)').toUpperCase(), {
    size: 32,
    bold: true,
    color: '#0F766E',
    align: 'center',
    spaceAfter: 10,
  });
  drawText(reportConfig.departmentName || 'Phòng Quản lý Chất lượng', {
    size: 24,
    italic: true,
    align: 'center',
    spaceAfter: 240,
  });
  drawText((reportConfig.reportTitle || 'BÁO CÁO PHÂN TÍCH VÀ ĐÁNH GIÁ HOẠT ĐỘNG BỆNH VIỆN').toUpperCase(), {
    size: 40,
    bold: true,
    color: '#101B2D',
    align: 'center',
    spaceAfter: 30,
  });
  drawText(`Kỳ báo cáo: ${analytics.filter.dateRange.label}`, { size: 26, bold: true, align: 'center', spaceAfter: 16 });
  drawText(`Số hiệu: ${reportConfig.reportCode || 'BC-QLCL'} | Ngày lập: ${dateStr}`, {
    size: 22,
    color: '#64748B',
    align: 'center',
    spaceAfter: 320,
  });
  drawText(`Người lập báo cáo: ${reportConfig.preparedBy || '................................'}`, {
    size: 24,
    align: 'center',
    spaceAfter: 14,
  });
  drawText(`${reportConfig.locationName || '................'}, ngày ${dateStr}`, {
    size: 22,
    italic: true,
    align: 'center',
  });

  // --- Body Content ---
  initPage();
  drawSectionHeading('PHẦN 1. THÔNG TIN CHUNG');
  drawTable(
    ['Hạng mục', 'Nội dung'],
    [
      ['Tên bệnh viện', reportConfig.hospitalName || 'Chưa cấu hình'],
      ['Bộ phận lập báo cáo', reportConfig.departmentName || '—'],
      ['Kỳ báo cáo (Asia/Ho_Chi_Minh)', analytics.filter.dateRange.label],
      ['Biểu mẫu phân tích', `${analytics.totalFormsSelected} biểu mẫu (${analytics.formsWithDataCount} có dữ liệu)`],
      ['Tổng phản hồi hợp lệ', `${analytics.validResponseCount} phản hồi (loại ngoài kỳ: ${analytics.excludedOutOfRangeCount})`],
    ],
    [1, 2.2]
  );

  drawSectionHeading('PHẦN 2. TÓM TẮT ĐIỀU HÀNH');
  drawText(aiAnalysis.executiveSummary.overview);
  aiAnalysis.executiveSummary.highlights.forEach((h) => drawText(`• ${h}`, { indent: 20, spaceAfter: 6 }));
  if (aiAnalysis.executiveSummary.limitations.length > 0) {
    drawText('Hạn chế chính:', { bold: true, spaceAfter: 4 });
    aiAnalysis.executiveSummary.limitations.forEach((l) => drawText(`• ${l}`, { indent: 20, spaceAfter: 6 }));
  }

  drawSectionHeading('PHẦN 3. KẾT QUẢ THEO BIỂU MẪU');
  drawTable(
    ['Biểu mẫu', 'Hợp lệ / Tổng', 'Hoàn thành', 'Điểm TB', 'Tỷ lệ đạt'],
    analytics.forms.map((f) => [
      f.formTitle,
      `${f.validInRange}/${f.totalResponses}`,
      `${f.avgCompletionRate}%`,
      f.avgScore !== null ? `${f.avgScore}` : '—',
      formatNum(f.passRate, '%'),
    ]),
    [3, 1.2, 1.1, 1.1, 1.1]
  );

  drawSectionHeading('PHẦN 4. KẾT QUẢ THEO KHOA / PHÒNG');
  drawTable(
    ['Khoa/Phòng', 'Phản hồi', 'Tỷ trọng', 'Điểm TB (/100)', 'Tỷ lệ đạt'],
    analytics.departments.map((d) => [
      d.department,
      String(d.responseCount),
      `${d.sharePercent}%`,
      formatNum(d.avgScore100),
      formatNum(d.passRate, '%'),
    ]),
    [2.8, 1, 1, 1.3, 1.1]
  );

  drawSectionHeading('PHẦN 5. SO SÁNH KỲ TRƯỚC – KỲ HIỆN TẠI');
  drawTable(
    ['Chỉ số', 'Kỳ trước', 'Kỳ hiện tại', 'Thay đổi %', 'Nhận xét'],
    analytics.periodComparisons.map((m) => [
      m.label,
      formatNum(m.previousValue, ` ${m.unit}`),
      formatNum(m.currentValue, ` ${m.unit}`),
      m.percentChange !== null ? `${m.percentChange > 0 ? '+' : ''}${m.percentChange}%` : 'K/XĐ',
      m.statusNote,
    ]),
    [2, 1.1, 1.1, 1, 2.3]
  );

  drawSectionHeading('PHẦN 6. PHÂN TÍCH PHẢN HỒI TỰ DO & ĐÁNH GIÁ CỦA AI');
  drawText(aiAnalysis.overallAssessment.summary);
  if (aiAnalysis.qualitativeSynthesis.suggestions.length > 0) {
    drawText('Kiến nghị từ phản hồi:', { bold: true, spaceAfter: 4 });
    aiAnalysis.qualitativeSynthesis.suggestions.forEach((s) => drawText(`• ${s}`, { indent: 20, spaceAfter: 6 }));
  }
  if (aiAnalysis.anomalies.length > 0) {
    drawText('Dấu hiệu bất thường cần xác minh:', { bold: true, spaceAfter: 4 });
    aiAnalysis.anomalies.forEach((a) =>
      drawText(`• [${a.severity}] ${a.title}: ${a.evidence} (${a.verificationNote})`, { indent: 20, spaceAfter: 6 })
    );
  }

  drawSectionHeading('PHẦN 7. KẾ HOẠCH CẢI TIẾN ĐỀ XUẤT');
  drawTable(
    ['Ưu tiên', 'Vấn đề', 'Giải pháp đề xuất', 'Đơn vị gợi ý', 'Chỉ số theo dõi'],
    aiAnalysis.improvementPlans.map((p) => [
      p.priority,
      p.issue,
      p.proposedSolution,
      p.suggestedUnit,
      p.trackingMetric,
    ]),
    [0.9, 1.8, 2.4, 1.3, 1.4]
  );

  drawSectionHeading('PHẦN 8. KẾT LUẬN');
  drawText(aiAnalysis.conclusion);
  if (aiAnalysis.manualNotes) {
    drawText(`Bổ sung của người lập báo cáo: ${aiAnalysis.manualNotes}`, { italic: true });
  }
  ensureSpace(170);
  drawTable(
    ['NGƯỜI LẬP BÁO CÁO', reportConfig.signerTitle || 'BAN GIÁM ĐỐC PHÊ DUYỆT'],
    [
      ['\n\n\n', '\n\n\n'],
      [reportConfig.preparedBy || '(Ký, ghi rõ họ tên)', reportConfig.signerName || '(Ký, đóng dấu)'],
    ],
    [1, 1]
  );

  // Charts Appendix
  if (chartImages.length > 0) {
    initPage();
    drawSectionHeading('PHỤ LỤC BIỂU ĐỒ PHÂN TÍCH');
    for (const ch of chartImages) {
      const img = new Image();
      img.src = ch.dataUrl;
      await new Promise<void>((resolve) => {
        img.onload = () => resolve();
        img.onerror = () => resolve();
      });
      const drawW = maxContentW;
      const drawH = Math.min(480, Math.round((img.height / (img.width || 1)) * drawW) || 440);
      ensureSpace(drawH + 56);
      drawText(ch.title, { size: 22, bold: true, color: '#101B2D', spaceAfter: 8 });
      ctx.drawImage(img, marginX, cursorY, drawW, drawH);
      cursorY += drawH + 28;
    }
  }

  // Stamp running header & footer page numbers onto every content page (skip cover page)
  const totalPages = pages.length;
  pages.forEach((pg, idx) => {
    const pctx = pg.getContext('2d')!;
    if (idx > 0) {
      pctx.fillStyle = '#64748B';
      pctx.font = `16px ${fontFamily}`;
      pctx.textAlign = 'right';
      pctx.fillText(`${reportConfig.hospitalName || 'MEDFORM OS'} — ${reportConfig.reportTitle}`, pageW - marginX, 52);
    }
    pctx.fillStyle = '#64748B';
    pctx.font = `16px ${fontFamily}`;
    pctx.textAlign = 'center';
    pctx.fillText(`Trang ${idx + 1} / ${totalPages}`, pageW / 2, pageH - 36);
  });

  const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
  const pdfW = pdf.internal.pageSize.getWidth();
  const pdfH = pdf.internal.pageSize.getHeight();
  pages.forEach((pg, idx) => {
    if (idx > 0) pdf.addPage();
    pdf.addImage(pg.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, pdfW, pdfH, undefined, 'FAST');
  });
  pdf.save(`${safeFileSlug(reportConfig.reportTitle)}.pdf`);
}

// =========================================================================
// 3. MICROSOFT EXCEL (.XLSX) EXPORTER — 7 Unified Sheets
// =========================================================================

export function exportHospitalReportExcel(params: {
  reportConfig: HospitalReportConfig;
  analytics: HospitalAnalyticsResult;
  aiAnalysis: AiHospitalAnalysisResult | null;
}) {
  const { reportConfig, analytics, aiAnalysis } = params;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Tổng quan
  const overviewRows: Array<Record<string, any>> = [
    { 'Hạng mục': 'Tên bệnh viện', 'Giá trị': reportConfig.hospitalName || 'Chưa cấu hình' },
    { 'Hạng mục': 'Tên báo cáo', 'Giá trị': reportConfig.reportTitle },
    { 'Hạng mục': 'Bộ phận lập báo cáo', 'Giá trị': reportConfig.departmentName },
    { 'Hạng mục': 'Kỳ báo cáo (Asia/Ho_Chi_Minh)', 'Giá trị': analytics.filter.dateRange.label },
    { 'Hạng mục': 'Kỳ so sánh', 'Giá trị': analytics.previousRange.label },
    { 'Hạng mục': 'Số biểu mẫu phân tích', 'Giá trị': analytics.totalFormsSelected },
    { 'Hạng mục': 'Số biểu mẫu có dữ liệu', 'Giá trị': analytics.formsWithDataCount },
    { 'Hạng mục': 'Tổng phản hồi thô', 'Giá trị': analytics.totalRawResponses },
    { 'Hạng mục': 'Phản hồi trùng lặp đã loại', 'Giá trị': analytics.duplicateRemovedCount },
    { 'Hạng mục': 'Phản hồi hợp lệ trong kỳ', 'Giá trị': analytics.validResponseCount },
    { 'Hạng mục': 'Phản hồi ngoài khoảng thời gian', 'Giá trị': analytics.excludedOutOfRangeCount },
    { 'Hạng mục': 'Phản hồi sai/thiếu định dạng ngày', 'Giá trị': analytics.excludedInvalidDateCount },
    { 'Hạng mục': 'Tỷ lệ hoàn thành TB (%)', 'Giá trị': analytics.avgCompletionRate },
    { 'Hạng mục': 'Điểm trung bình (/100)', 'Giá trị': analytics.avgScore100 ?? '' },
    { 'Hạng mục': 'Điểm cao nhất (/100)', 'Giá trị': analytics.maxScore100 ?? '' },
    { 'Hạng mục': 'Điểm thấp nhất (/100)', 'Giá trị': analytics.minScore100 ?? '' },
    { 'Hạng mục': 'Tỷ lệ đạt (%)', 'Giá trị': analytics.passRate ?? '' },
    { 'Hạng mục': 'Tỷ lệ hài lòng (%)', 'Giá trị': analytics.satisfactionRate ?? '' },
    { 'Hạng mục': 'Nhận định xu hướng', 'Giá trị': analytics.trendSummaryNote },
  ];
  if (aiAnalysis?.conclusion) {
    overviewRows.push({ 'Hạng mục': 'Kết luận AI', 'Giá trị': aiAnalysis.conclusion });
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(overviewRows), 'Tổng quan');

  // Sheet 2: Danh sách biểu mẫu
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      analytics.forms.map((f) => ({
        'Biểu mẫu': f.formTitle,
        'Thư mục con': f.folderPath || '(Gốc)',
        'Nguồn đọc': f.source,
        'Trạng thái': f.syncStatus,
        'Tổng thô': f.totalResponses,
        'Hợp lệ trong kỳ': f.validInRange,
        'Ngoài kỳ': f.excludedOutOfRange,
        'Hoàn thành TB (%)': f.avgCompletionRate,
        'Điểm TB': f.avgScore ?? '',
        'Thang điểm': f.scaleLabel ?? '',
        'Tỷ lệ đạt (%)': f.passRate ?? '',
        'Hài lòng (%)': f.satisfactionRate ?? '',
      }))
    ),
    'Danh sách biểu mẫu'
  );

  // Sheet 3: Dữ liệu phản hồi (ẩn email/thông tin nhạy cảm nếu cần)
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      analytics.validResponses.slice(0, 5000).map((r) => ({
        'Biểu mẫu': r.formTitle,
        'Thời điểm gửi': r.submittedAtRaw,
        'Thời điểm đánh giá': r.evaluatedAtRaw,
        'Khoa/Phòng': r.department,
        'Người đánh giá': r.evaluator,
        'Nhân viên được đánh giá': reportConfig.allowEmployeeBreakdown ? r.employee : '(Đã ẩn)',
        'Điểm': r.score ?? '',
        'Thang tối đa': r.maxScore ?? '',
        'Điểm quy đổi /100': r.normalizedScore100 ?? '',
        'Hoàn thành (%)': r.completionRate,
      }))
    ),
    'Dữ liệu phản hồi'
  );

  // Sheet 4: Thống kê khoa phòng
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      analytics.departments.map((d) => ({
        'Khoa/Phòng': d.department,
        'Số phản hồi': d.responseCount,
        'Tỷ trọng (%)': d.sharePercent,
        'Số biểu mẫu': d.formsCovered,
        'Điểm TB (/100)': d.avgScore100 ?? '',
        'Điểm TB kỳ trước': d.prevAvgScore100 ?? '',
        'Chênh lệch': d.deltaScore100 ?? '',
        'Tỷ lệ đạt (%)': d.passRate ?? '',
        'Hài lòng (%)': d.satisfactionRate ?? '',
        'Tiêu chí hạn chế': d.weakCriteria.join('; '),
      }))
    ),
    'Thống kê khoa phòng'
  );

  // Sheet 5: Thống kê tiêu chí
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      analytics.criteria.map((c) => ({
        'Biểu mẫu': c.formTitle,
        'Tiêu chí': c.criteriaTitle,
        'Loại': c.kind,
        'Trả lời hợp lệ': c.validAnswers,
        'Bỏ trống': c.blankAnswers,
        'Tỷ lệ trả lời (%)': c.responseRate,
        'Điểm TB gốc': c.avgValue ?? '',
        'Thang đo': c.maxDetectedScale ?? '',
        'Điểm TB (/100)': c.normalizedAvg100 ?? '',
        'Tỷ lệ đạt (%)': c.passRate ?? '',
        'Ghi chú': c.uncomparableNote ?? '',
      }))
    ),
    'Thống kê tiêu chí'
  );

  // Sheet 6: So sánh thời gian
  XLSX.utils.book_append_sheet(
    wb,
    XLSX.utils.json_to_sheet(
      analytics.periodComparisons.map((m) => ({
        'Chỉ số': m.label,
        'Đơn vị': m.unit,
        'Kỳ trước': m.previousValue ?? '',
        'Kỳ hiện tại': m.currentValue ?? '',
        'Chênh lệch tuyệt đối': m.absoluteDelta ?? '',
        'Thay đổi (%)': m.percentChange ?? 'K/XĐ',
        'Nhận xét': m.statusNote,
      }))
    ),
    'So sánh thời gian'
  );

  // Sheet 7: Dữ liệu biểu đồ
  const chartDataRows: Array<Record<string, any>> = [
    ...analytics.trendSeries.map((t) => ({
      'Loại biểu đồ': 'Xu hướng thời gian',
      'Nhãn': t.label,
      'Giá trị 1 (Phản hồi)': t.responseCount,
      'Giá trị 2 (Điểm /100)': t.avgScore100 ?? '',
    })),
    ...analytics.scoreDistribution.map((b) => ({
      'Loại biểu đồ': 'Phân bố điểm',
      'Nhãn': b.range,
      'Giá trị 1 (Số lượng)': b.count,
      'Giá trị 2 (Tỷ trọng %)': b.percent,
    })),
    ...analytics.paretoIssues.map((p) => ({
      'Loại biểu đồ': 'Pareto vấn đề',
      'Nhãn': p.label,
      'Giá trị 1 (Lượt không đạt)': p.count,
      'Giá trị 2 (Tích lũy %)': p.cumulativePercent,
    })),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(chartDataRows), 'Dữ liệu biểu đồ');

  XLSX.writeFile(wb, `${safeFileSlug(reportConfig.reportTitle)}.xlsx`);
}
