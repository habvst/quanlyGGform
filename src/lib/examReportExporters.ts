/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import { ExamAiAnalysis, ExamDashboardSnapshot } from './examTypes';
import { formatVietnamDateTime, slugifyVietnameseFilename } from './examEngine';

function toAsciiSafe(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D');
}

export function buildExamReportFileName(examName: string, examDate: string, ext: 'pdf' | 'xlsx'): string {
  const nameSlug = slugifyVietnameseFilename(examName);
  const dateSlug = (examDate || new Date().toISOString().slice(0, 10)).replace(/[^0-9]/g, '');
  return `BAO_CAO_KY_THI_${nameSlug}_${dateSlug}.${ext}`;
}

export function createExamReportPdfBlob(
  snapshot: ExamDashboardSnapshot,
  aiAnalysis?: ExamAiAnalysis | null
): { blob: Blob; fileName: string } {
  const { exam, stats, ranking } = snapshot;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 14;
  let y = 16;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageH - 16) {
      doc.addPage();
      y = 16;
    }
  };

  // Header Banner
  doc.setFillColor(15, 118, 110);
  doc.rect(0, 0, pageW, 28, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont('helvetica', 'bold');
  doc.text('BAO CAO KET QUA KY THI TRUC TUYEN', margin, 12);
  doc.setFontSize(10);
  doc.setFont('helvetica', 'normal');
  doc.text(toAsciiSafe(`${exam.examName}  |  Ma ky thi: ${exam.examId}`), margin, 20);
  y = 36;

  // Section A: Overview
  doc.setTextColor(23, 43, 58);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('PHAN A - TONG QUAN KY THI', margin, y);
  y += 6;

  doc.setFontSize(9.5);
  doc.setFont('helvetica', 'normal');
  const overviewLines = [
    `Thoi gian to chuc: ${formatVietnamDateTime(exam.startTimeIso)} - ${formatVietnamDateTime(exam.endTimeIso)} (UTC+7)`,
    `Thoi luong lam bai: ${exam.durationMinutes} phut | Nguong Dat: ${exam.passScorePercent}% | Thang diem: ${exam.maxScore}`,
    `Tong tham gia/ghi nhan: ${stats.totalRegisteredOrStarted} | Da nop: ${stats.submittedCount} | Chua nop: ${stats.unsubmittedCount} | Nop muon: ${stats.lateCount}`,
    `Ty le hoan thanh: ${stats.completionRatePercent}% | Diem TB: ${stats.averageScore ?? 'Chua co'} | Cao nhat: ${stats.highestScore ?? '—'} | Thap nhat: ${stats.lowestScore ?? '—'}`,
    `Ty le Dat: ${stats.passRatePercent !== null ? `${stats.passRatePercent}% (${stats.passCount} Dat / ${stats.failCount} Chua dat)` : 'Chua du du lieu cham diem'}`,
  ];
  for (const line of overviewLines) {
    ensureSpace(6);
    doc.text(toAsciiSafe(line), margin, y);
    y += 5.5;
  }
  y += 4;

  // Score distribution mini-bars
  ensureSpace(34);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.text('Phan bo diem so:', margin, y);
  y += 5;
  const maxCount = Math.max(1, ...stats.scoreBuckets.map((b) => b.count));
  stats.scoreBuckets.forEach((b) => {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text(b.label, margin, y + 3);
    const barMaxW = 100;
    const barW = (b.count / maxCount) * barMaxW;
    doc.setFillColor(226, 232, 240);
    doc.rect(margin + 22, y, barMaxW, 4, 'F');
    doc.setFillColor(15, 118, 110);
    if (barW > 0) doc.rect(margin + 22, y, barW, 4, 'F');
    doc.text(`${b.count} bai (${b.percentage}%)`, margin + 126, y + 3);
    y += 6;
  });
  y += 5;

  // Section B: Ranking Table
  ensureSpace(18);
  doc.setTextColor(23, 43, 58);
  doc.setFontSize(11);
  doc.setFont('helvetica', 'bold');
  doc.text('PHAN B - BANG XEP HANG CHINH THUC', margin, y);
  y += 6;

  // Table Header
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, y, pageW - margin * 2, 7, 'F');
  doc.setFontSize(8.5);
  doc.setFont('helvetica', 'bold');
  doc.text('Hang', margin + 2, y + 4.8);
  doc.text('Ho ten', margin + 15, y + 4.8);
  doc.text('Email', margin + 66, y + 4.8);
  doc.text('Diem', margin + 122, y + 4.8);
  doc.text('Thoi gian', margin + 144, y + 4.8);
  doc.text('Nop luc', margin + 162, y + 4.8);
  y += 8;

  doc.setFont('helvetica', 'normal');
  if (ranking.length === 0) {
    doc.text('Chua co bai thi nao duoc cham diem tu dong de xep hang.', margin + 2, y + 3);
    y += 8;
  } else {
    ranking.forEach((r) => {
      ensureSpace(7);
      if (r.rank <= 3) {
        doc.setFillColor(240, 253, 250);
        doc.rect(margin, y - 0.5, pageW - margin * 2, 6, 'F');
      }
      doc.setTextColor(23, 43, 58);
      doc.text(`#${r.rank}`, margin + 2, y + 3.5);
      doc.text(toAsciiSafe(r.fullName).slice(0, 26), margin + 15, y + 3.5);
      doc.text(toAsciiSafe(r.email).slice(0, 28), margin + 66, y + 3.5);
      doc.text(`${r.score}/${r.maxScore}`, margin + 122, y + 3.5);
      doc.text(r.durationLabel.slice(0, 10), margin + 144, y + 3.5);
      doc.text(toAsciiSafe(formatVietnamDateTime(r.submitTime)).slice(0, 16), margin + 162, y + 3.5);
      y += 6.2;
    });
  }
  y += 6;

  // Section C & D: AI Analysis
  if (aiAnalysis) {
    const addParagraphBlock = (title: string, content: string) => {
      ensureSpace(16);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(15, 118, 110);
      doc.text(toAsciiSafe(title), margin, y);
      y += 5;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(30, 41, 59);
      const wrapped = doc.splitTextToSize(toAsciiSafe(content || ''), pageW - margin * 2);
      for (const line of wrapped) {
        ensureSpace(5);
        doc.text(line, margin, y);
        y += 4.5;
      }
      y += 3;
    };

    addParagraphBlock('PHAN C - PHAN TICH KET QUA TU GEMINI AI', aiAnalysis.overviewSummary);
    addParagraphBlock('Muc do hoan thanh', aiAnalysis.completionAssessment);
    addParagraphBlock('Phan bo diem so', aiAnalysis.scoreDistributionAnalysis);
    addParagraphBlock('Danh gia ty le Dat / Chua dat', aiAnalysis.passFailAnalysis);
    if (aiAnalysis.keyObservations?.length) {
      addParagraphBlock(
        'Cac van de can luu y',
        aiAnalysis.keyObservations.map((o, i) => `${i + 1}. ${o}`).join('\n')
      );
    }
    addParagraphBlock('PHAN D - KET LUAN VA DE XUAT', aiAnalysis.conclusion);
    if (aiAnalysis.recommendations?.length) {
      addParagraphBlock(
        'De xuat hanh dong',
        aiAnalysis.recommendations.map((o, i) => `${i + 1}. ${o}`).join('\n')
      );
    }
  }

  // Footer page numbers
  const totalPages = doc.getNumberOfPages();
  for (let i = 1; i <= totalPages; i++) {
    doc.setPage(i);
    doc.setFontSize(8);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `MEDFORM OS - Xuat luc ${toAsciiSafe(formatVietnamDateTime(Date.now(), true))} | Trang ${i}/${totalPages}`,
      margin,
      pageH - 7
    );
  }

  const fileName = buildExamReportFileName(exam.examName, exam.examDate, 'pdf');
  return { blob: doc.output('blob'), fileName };
}

export function exportExamReportPdf(
  snapshot: ExamDashboardSnapshot,
  aiAnalysis?: ExamAiAnalysis | null
): { fileName: string; blob: Blob } {
  const { blob, fileName } = createExamReportPdfBlob(snapshot, aiAnalysis);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { fileName, blob };
}

export function exportExamReportExcel(
  snapshot: ExamDashboardSnapshot,
  aiAnalysis?: ExamAiAnalysis | null
): string {
  const { exam, stats, ranking, results, logs } = snapshot;
  const wb = XLSX.utils.book_new();

  // Sheet 1: Overview
  const overviewRows = [
    ['THÔNG TIN KỲ THI', 'GIÁ TRỊ'],
    ['Mã kỳ thi', exam.examId],
    ['Tên kỳ thi', exam.examName],
    ['Google Form ID', exam.formId],
    ['Google Sheet ID', exam.spreadsheetId],
    ['Thời gian bắt đầu (VN)', formatVietnamDateTime(exam.startTimeIso)],
    ['Thời gian kết thúc (VN)', formatVietnamDateTime(exam.endTimeIso)],
    ['Thời gian làm bài (phút)', exam.durationMinutes],
    ['Tổng thí sinh ghi nhận', stats.totalRegisteredOrStarted],
    ['Đã nộp bài', stats.submittedCount],
    ['Chưa nộp bài', stats.unsubmittedCount],
    ['Nộp muộn', stats.lateCount],
    ['Tỷ lệ hoàn thành (%)', stats.completionRatePercent],
    ['Điểm trung bình', stats.averageScore ?? 'Chưa có'],
    ['Điểm cao nhất', stats.highestScore ?? 'Chưa có'],
    ['Điểm thấp nhất', stats.lowestScore ?? 'Chưa có'],
    ['Tỷ lệ Đạt (%)', stats.passRatePercent ?? 'Chưa có'],
  ];
  if (aiAnalysis) {
    overviewRows.push(['Nhận định AI (Tổng quan)', aiAnalysis.overviewSummary]);
    overviewRows.push(['Kết luận AI', aiAnalysis.conclusion]);
  }
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(overviewRows), 'TONG_QUAN');

  // Sheet 2: Ranking
  const rankingRows = [
    ['Hạng', 'Họ và tên', 'Email', 'Mã nhân viên', 'Điểm', 'Thang điểm', 'Tỷ lệ (%)', 'Thời gian làm bài', 'Thời điểm nộp', 'Nộp muộn'],
    ...ranking.map((r) => [
      r.rank,
      r.fullName,
      r.email,
      r.employeeCode,
      r.score,
      r.maxScore,
      r.scorePercent,
      r.durationLabel,
      formatVietnamDateTime(r.submitTime, true),
      r.isLate ? 'Có' : 'Không',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rankingRows), 'BANG_XEP_HANG');

  // Sheet 3: All Results / Participants
  const resultRows = [
    ['Mã thí sinh', 'Họ và tên', 'Email', 'Mã nhân viên', 'Bắt đầu', 'Nộp bài', 'Thời gian làm bài', 'Điểm', 'Thang điểm', 'Trạng thái chấm', 'Trạng thái', 'Hạng'],
    ...results.map((r) => [
      r.participantId,
      r.fullName,
      r.email,
      r.employeeCode,
      formatVietnamDateTime(r.startTime, true),
      r.submitTime ? formatVietnamDateTime(r.submitTime, true) : 'Chưa nộp',
      r.durationLabel,
      r.score ?? '',
      r.maxScore,
      r.resultStatus,
      r.status,
      r.rank ?? '',
    ]),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(resultRows), 'KET_QUA_CHI_TIET');

  // Sheet 4: Logs
  const logRows = [
    ['Thời gian', 'Hành động', 'Mô tả', 'Trạng thái', 'Lỗi'],
    ...logs.map((l) => [formatVietnamDateTime(l.timestamp, true), l.action, l.description, l.status, l.errorMessage || '']),
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(logRows), 'NHAT_KY');

  const fileName = buildExamReportFileName(exam.examName, exam.examDate, 'xlsx');
  XLSX.writeFile(wb, fileName);
  return fileName;
}
