/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from 'react';
import {
  Trash2,
  Search,
  ArrowLeft,
  RefreshCw,
  FileSpreadsheet,
  Download,
  AlertTriangle,
  ArrowUpDown,
  Calendar,
  Mail,
  Info,
  User,
  Clock,
  X,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { FormResponseData, GoogleFormInfo } from '../types';
import jsPDF from 'jspdf';
import * as XLSX from 'xlsx';

const safeParseDate = (dateStr: string): Date | null => {
  if (!dateStr) return null;

  const parts = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/);
  if (parts) {
    const day = parseInt(parts[1], 10);
    const month = parseInt(parts[2], 10) - 1;
    const year = parseInt(parts[3], 10);
    const hour = parts[4] ? parseInt(parts[4], 10) : 0;
    const minute = parts[5] ? parseInt(parts[5], 10) : 0;
    const second = parts[6] ? parseInt(parts[6], 10) : 0;
    const parsedDate = new Date(year, month, day, hour, minute, second);
    if (!isNaN(parsedDate.getTime())) return parsedDate;
  }

  const d = new Date(dateStr);
  if (!isNaN(d.getTime())) return d;

  return null;
};

const formatDisplayDate = (dateStr: string): string => {
  const d = safeParseDate(dateStr);
  if (d) {
    const day = String(d.getDate()).padStart(2, '0');
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const year = d.getFullYear();
    return `${day}/${month}/${year}`;
  }
  return dateStr;
};

const normalizeEmailOrName = (str: string): string => {
  if (!str) return '';
  const trimmed = str.trim();
  if (trimmed.includes('@')) {
    return trimmed.toLowerCase();
  }
  return trimmed
    .split(/\s+/)
    .map((word) => {
      if (!word) return '';
      return word.charAt(0).toUpperCase() + word.slice(1).toLowerCase();
    })
    .join(' ');
};

const removeVietnameseTones = (str: string): string => {
  if (!str) return '';
  let result = str;
  result = result.replace(/à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ/g, 'a');
  result = result.replace(/À|Á|Ạ|Ả|Ã|Â|Ầ|Ấ|Ậ|Ẩ|Ẫ|Ă|Ằ|Ắ|Ặ|Ẳ|Ẵ/g, 'A');
  result = result.replace(/è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ/g, 'e');
  result = result.replace(/È|É|Ẹ|Ẻ|Ẽ|Ê|Ề|Ế|Ệ|Ể|Ễ/g, 'E');
  result = result.replace(/ì|í|ị|ỉ|ĩ/g, 'i');
  result = result.replace(/Ì|Í|Ị|Ỉ|Ĩ/g, 'I');
  result = result.replace(/ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ/g, 'o');
  result = result.replace(/Ò|Ó|Ọ|Ỏ|Õ|Ô|Ồ|Ố|Ộ|Ổ|Ỗ|Ơ|Ờ|Ớ|Ợ|Ở|Ỡ/g, 'O');
  result = result.replace(/ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ/g, 'u');
  result = result.replace(/Ù|Ú|Ụ|Ủ|Ũ|Ư|Ừ|Ứ|Ự|Ử|Ữ/g, 'U');
  result = result.replace(/ỳ|ý|ỵ|ỷ|ỹ/g, 'y');
  result = result.replace(/Ỳ|Ý|Ỵ|Ỷ|Ỹ/g, 'Y');
  result = result.replace(/đ/g, 'd');
  result = result.replace(/Đ/g, 'D');

  try {
    result = result.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  } catch {
    // Fallback
  }
  return result;
};

interface ResponsesListProps {
  form: GoogleFormInfo;
  responses: FormResponseData[];
  headers: string[];
  rawRows: string[][];
  onBack: () => void;
  onRefresh: () => void;
  onDeleteResponse: (responseId: string, email: string, timestamp: string, rowIndex: number) => Promise<void>;
  onDeleteMultipleResponses?: (
    selectedItems: Array<{ responseId: string; email: string; timestamp: string; rowIndex: number }>
  ) => Promise<void>;
  isDeleting: boolean;
  onDeleteAllResponses: () => Promise<void>;
  isDeletingAll: boolean;
}

export default function ResponsesList({
  form,
  responses,
  headers,
  rawRows,
  onBack,
  onRefresh,
  onDeleteResponse,
  onDeleteMultipleResponses,
  isDeleting,
  onDeleteAllResponses,
  isDeletingAll,
}: ResponsesListProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [filterEmail, setFilterEmail] = useState('');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [viewMode, setViewMode] = useState<'simple' | 'full'>('simple');

  const getTargetIndices = (cols: string[]) => {
    const lowercaseHeaders = cols.map((h) => h.toLowerCase().trim());

    let scoreIdx = lowercaseHeaders.findIndex(
      (h) => h === 'điểm số' || h.includes('điểm số') || h === 'điểm' || h.includes('score')
    );
    if (scoreIdx === -1) scoreIdx = 1;

    let evaluatorIdx = lowercaseHeaders.findIndex(
      (h) =>
        (h.includes('người đánh giá') || h.includes('giám sát') || h === 'người chấm') &&
        !h.includes('được đánh giá')
    );
    if (evaluatorIdx === -1) {
      evaluatorIdx = lowercaseHeaders.findIndex((h) => h.includes('người đánh giá') || h === 'người đánh giá');
    }
    if (evaluatorIdx === -1) evaluatorIdx = 2;

    let evaluatedIdx = lowercaseHeaders.findIndex(
      (h) =>
        h.includes('người được đánh giá') ||
        h.includes('nhân viên được') ||
        h.includes('họ và tên') ||
        h.includes('họ tên')
    );
    if (evaluatedIdx === -1) {
      evaluatedIdx = lowercaseHeaders.findIndex(
        (h) => h.includes('tên') && h !== 'người đánh giá' && !h.includes('người đánh giá')
      );
    }
    if (evaluatedIdx === -1) evaluatedIdx = 3;

    let timestampIdx = lowercaseHeaders.findIndex(
      (h) => h.includes('dấu thời gian') || h.includes('timestamp')
    );
    if (timestampIdx === -1) timestampIdx = 0;

    let evalTimeIdx = lowercaseHeaders.findIndex(
      (h) =>
        h.includes('thời gian đánh giá') ||
        h.includes('ngày đánh giá') ||
        h.includes('thời gian thực hiện') ||
        (h.includes('thời gian') && !h.includes('dấu') && !h.includes('timestamp')) ||
        h === 'ngày' ||
        h === 'date'
    );
    if (evalTimeIdx === -1) {
      evalTimeIdx = lowercaseHeaders.findIndex(
        (h, idx) =>
          idx !== timestampIdx &&
          (h.includes('ngày') || h.includes('thời gian') || h.includes('time') || h.includes('date'))
      );
    }
    if (evalTimeIdx === -1) {
      evalTimeIdx = lowercaseHeaders.length > 4 ? 4 : timestampIdx !== 0 ? 0 : 4;
    }

    return { scoreIdx, evaluatorIdx, evaluatedIdx, evalTimeIdx, timestampIdx };
  };

  const { scoreIdx, evaluatorIdx, evaluatedIdx, evalTimeIdx, timestampIdx } = getTargetIndices(
    headers && headers.length > 0
      ? headers
      : [
          'Dấu thời gian',
          'Điểm số',
          'Người đánh giá',
          'Họ và tên người được đánh giá',
          'Thời gian đánh giá :',
          'Khoa - Bộ phận',
        ]
  );

  const focusedCols = [
    { key: 'timestamp', title: headers?.[timestampIdx] || 'Dấu thời gian', index: timestampIdx },
    { key: 'score', title: headers?.[scoreIdx] || 'Điểm số', index: scoreIdx },
    { key: 'evaluator', title: headers?.[evaluatorIdx] || 'Người đánh giá', index: evaluatorIdx },
    { key: 'evaluated', title: headers?.[evaluatedIdx] || 'Họ và tên người được đánh giá', index: evaluatedIdx },
    { key: 'evalTime', title: headers?.[evalTimeIdx] || 'Thời gian đánh giá', index: evalTimeIdx },
  ];

  const getRowMainDetails = (row: string[] | undefined, cols: string[], timestamp: string, email: string) => {
    if (!row || !cols) {
      return { name: email || 'Ẩn danh', date: timestamp, dept: '-' };
    }
    const lowercaseHeaders = cols.map((h) => h.toLowerCase().trim());

    let nameIdx = lowercaseHeaders.findIndex((h) => {
      const isNameLabel =
        h.includes('họ và tên') ||
        h.includes('họ tên') ||
        h.includes('người được đánh giá') ||
        h.includes('người đánh giá') ||
        h === 'tên' ||
        h.endsWith(' tên') ||
        h.includes('nhân viên');
      const containsProcedure =
        h.includes('quy trình') || h.includes('procedure') || h.includes('form') || h.includes('bài');
      return isNameLabel && !containsProcedure;
    });

    if (nameIdx === -1) {
      nameIdx = lowercaseHeaders.findIndex((h) => {
        const isNameLabel = h.includes('tên') || h.includes('name');
        const containsProcedure =
          h.includes('quy trình') || h.includes('procedure') || h.includes('form') || h.includes('bài');
        return isNameLabel && !containsProcedure;
      });
    }

    let dateIdx = lowercaseHeaders.findIndex(
      (h) =>
        h.includes('thời gian đánh giá') ||
        h.includes('ngày đánh giá') ||
        (h.includes('thời gian') && h.includes('đánh giá')) ||
        h === 'ngày' ||
        h === 'date'
    );
    if (dateIdx === -1) {
      dateIdx = lowercaseHeaders.findIndex((h) => h.includes('dấu thời gian') || h.includes('timestamp'));
    }

    const deptIdx = lowercaseHeaders.findIndex(
      (h) =>
        h.includes('khoa - bộ phận') ||
        h.includes('khoa phòng') ||
        h.includes('bộ phận') ||
        h.includes('phòng ban') ||
        h.includes('chuyên khoa') ||
        h === 'khoa' ||
        h === 'bộ phận' ||
        h.includes('đơn vị')
    );

    const name = nameIdx !== -1 && row[nameIdx] ? row[nameIdx] : email !== 'Ẩn danh' ? email : '';
    const rawDate = dateIdx !== -1 && row[dateIdx] ? row[dateIdx] : timestamp;
    const dept = deptIdx !== -1 && row[deptIdx] ? row[deptIdx] : '';

    let fallbackName = name;
    if (!fallbackName) {
      for (let c = 1; c < row.length; c++) {
        const val = row[c]?.trim();
        if (val && !val.includes('@') && isNaN(Number(val)) && val.length > 2 && !val.includes('/') && !val.includes(':')) {
          fallbackName = val;
          break;
        }
      }
    }

    return {
      name: normalizeEmailOrName(fallbackName || 'Ẩn danh'),
      date: rawDate,
      dept: dept || '-',
    };
  };

  const filteredResponses = responses
    .filter((item) => {
      const rawSearch = searchTerm.trim();
      if (!rawSearch) {
        return filterEmail ? item.email.toLowerCase().includes(filterEmail.toLowerCase()) : true;
      }

      const terms = rawSearch
        .split(/[;,+|]+/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

      if (terms.length === 0) {
        return filterEmail ? item.email.toLowerCase().includes(filterEmail.toLowerCase()) : true;
      }

      const valuesToSearch = [
        ...(item.rowValues || Object.values(item.answers)),
        item.email,
        item.timestamp,
      ].map((v) => (v || '').toString().toLowerCase());

      const matchesSearch = terms.every((term) => valuesToSearch.some((val) => val.includes(term)));
      const matchesEmail = filterEmail ? item.email.toLowerCase().includes(filterEmail.toLowerCase()) : true;

      return matchesSearch && matchesEmail;
    })
    .sort((a, b) => {
      const rawValA = a.rowValues?.[evalTimeIdx] || a.timestamp;
      const rawValB = b.rowValues?.[evalTimeIdx] || b.timestamp;
      const dateA = safeParseDate(rawValA);
      const dateB = safeParseDate(rawValB);
      const timeA = dateA ? dateA.getTime() : 0;
      const timeB = dateB ? dateB.getTime() : 0;

      if (timeA && timeB) {
        return sortOrder === 'desc' ? timeB - timeA : timeA - timeB;
      }
      return sortOrder === 'desc' ? rawValB.localeCompare(rawValA) : rawValA.localeCompare(rawValB);
    });

  const [showConfirm, setShowConfirm] = useState(false);
  const [showAllClearConfirm, setShowAllClearConfirm] = useState(false);
  const [selectedToDelete, setSelectedToDelete] = useState<{
    id: string;
    email: string;
    timestamp: string;
    rowIndex: number;
  } | null>(null);

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [showBulkDeleteConfirm, setShowBulkDeleteConfirm] = useState(false);
  const lastClickedIdxRef = useRef<number | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [pageSize, setPageSize] = useState<number>(25);

  const effectivePageSize = pageSize === 0 ? Math.max(1, filteredResponses.length) : pageSize;
  const totalPages = Math.max(1, Math.ceil(filteredResponses.length / effectivePageSize));
  const safeCurrentPage = Math.min(currentPage, totalPages);
  const pageStartIndex = (safeCurrentPage - 1) * effectivePageSize;
  const paginatedResponses =
    pageSize === 0
      ? filteredResponses
      : filteredResponses.slice(pageStartIndex, pageStartIndex + effectivePageSize);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchTerm, filterEmail, sortOrder, form.id, pageSize]);

  useEffect(() => {
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isDeleting && !isDeletingAll) {
        setShowConfirm(false);
        setShowAllClearConfirm(false);
        setShowBulkDeleteConfirm(false);
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isDeleting, isDeletingAll]);

  useEffect(() => {
    const validIds = new Set(responses.map((r) => r.responseId));
    setSelectedIds((prev) => {
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
    lastClickedIdxRef.current = null;
  }, [responses]);

  const handleToggleSelectAll = () => {
    const allFilteredIds = filteredResponses.map((r) => r.responseId);
    const allSelected = allFilteredIds.length > 0 && allFilteredIds.every((id) => selectedIds.includes(id));
    if (allSelected) {
      setSelectedIds((prev) => prev.filter((id) => !allFilteredIds.includes(id)));
    } else {
      setSelectedIds((prev) => Array.from(new Set([...prev, ...allFilteredIds])));
    }
    lastClickedIdxRef.current = null;
  };

  const handleToggleSelectItem = (responseId: string, rowDisplayIdx?: number, shiftKey?: boolean) => {
    if (
      shiftKey &&
      typeof rowDisplayIdx === 'number' &&
      lastClickedIdxRef.current !== null &&
      lastClickedIdxRef.current !== rowDisplayIdx
    ) {
      const start = Math.min(lastClickedIdxRef.current, rowDisplayIdx);
      const end = Math.max(lastClickedIdxRef.current, rowDisplayIdx);
      const rangeIds = filteredResponses.slice(start, end + 1).map((r) => r.responseId);
      const shouldSelect = !selectedIds.includes(responseId);

      setSelectedIds((prev) => {
        if (shouldSelect) {
          return Array.from(new Set([...prev, ...rangeIds]));
        }
        const rangeSet = new Set(rangeIds);
        return prev.filter((id) => !rangeSet.has(id));
      });
    } else {
      setSelectedIds((prev) =>
        prev.includes(responseId) ? prev.filter((id) => id !== responseId) : [...prev, responseId]
      );
    }

    if (typeof rowDisplayIdx === 'number') {
      lastClickedIdxRef.current = rowDisplayIdx;
    }
  };

  const selectedDetailsToBulkDelete = React.useMemo(() => {
    return filteredResponses
      .filter((r) => selectedIds.includes(r.responseId))
      .map((r) => {
        const actualRowIdx =
          r.originalIndex !== undefined
            ? r.originalIndex
            : rawRows.findIndex((row) => row[0] === r.timestamp && (row[1] || 'Ẩn danh') === r.email);

        const rowDetails = getRowMainDetails(r.rowValues, headers, r.timestamp, r.email);

        return {
          responseId: r.responseId,
          email: r.email,
          timestamp: r.timestamp,
          rowIndex: actualRowIdx,
          name: rowDetails.name,
          date: rowDetails.date,
          dept: rowDetails.dept,
        };
      });
  }, [selectedIds, filteredResponses, rawRows, headers]);

  const handleConfirmBulkDelete = async () => {
    if (onDeleteMultipleResponses && selectedDetailsToBulkDelete.length > 0) {
      await onDeleteMultipleResponses(
        selectedDetailsToBulkDelete.map((item) => ({
          responseId: item.responseId,
          email: item.email,
          timestamp: item.timestamp,
          rowIndex: item.rowIndex,
        }))
      );
      setSelectedIds([]);
      setShowBulkDeleteConfirm(false);
    }
  };

  const uniqueEmails = React.useMemo(() => {
    const emailMap = new Map<string, string>();
    responses.forEach((r) => {
      if (r.email && r.email !== 'Ẩn danh') {
        const normalized = normalizeEmailOrName(r.email);
        const lowercaseKey = normalized.toLowerCase();
        if (!emailMap.has(lowercaseKey)) {
          emailMap.set(lowercaseKey, normalized);
        }
      }
    });
    return Array.from(emailMap.values()).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [responses]);

  const handleOpenConfirm = (id: string, email: string, timestamp: string, rowIndex: number) => {
    setSelectedToDelete({ id, email, timestamp, rowIndex });
    setShowConfirm(true);
  };

  const handleConfirmDelete = async () => {
    if (selectedToDelete) {
      await onDeleteResponse(
        selectedToDelete.id,
        selectedToDelete.email,
        selectedToDelete.timestamp,
        selectedToDelete.rowIndex
      );
      setShowConfirm(false);
      setSelectedToDelete(null);
    }
  };

  const handleConfirmClearAll = async () => {
    await onDeleteAllResponses();
    setShowAllClearConfirm(false);
  };

  const handleExportPDF = () => {
    const doc = new jsPDF({
      orientation: 'p',
      unit: 'mm',
      format: 'a4',
    });

    doc.setFillColor(16, 27, 45);
    doc.rect(0, 0, 210, 40, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18);
    doc.text(removeVietnameseTones('BAO CAO KET QUA PHAN HOI BIEU MAU'), 15, 17);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(11);
    doc.setTextColor(226, 232, 240);
    doc.text(removeVietnameseTones(`Bieu mau: ${form.title.toUpperCase()}`), 15, 24);
    doc.text(
      removeVietnameseTones(
        `Tong so phan hoi: ${responses.length} | Ngay xuat: ${new Date().toLocaleDateString('vi-VN')}`
      ),
      15,
      30
    );

    doc.setFillColor(248, 250, 252);
    doc.rect(15, 48, 180, 24, 'F');
    doc.setDrawColor(226, 232, 240);
    doc.rect(15, 48, 180, 24);

    doc.setTextColor(51, 65, 85);
    doc.setFontSize(10);
    doc.setFont('helvetica', 'bold');
    doc.text(removeVietnameseTones('CAI DAT QUY TAC HIEN THI:'), 20, 54);

    doc.setFont('helvetica', 'normal');
    doc.text(removeVietnameseTones(`- Gioi han thoi gian: ${form.settings?.enableTimeLimit ? 'BAT' : 'TAT'}`), 20, 60);
    doc.text(
      removeVietnameseTones(
        `- Gioi han luot: ${form.settings?.enableMaxResponses ? `BAT (${form.settings.maxResponses})` : 'TAT'}`
      ),
      20,
      66
    );
    doc.text(
      removeVietnameseTones(`- Kiem duyet whitelist: ${form.settings?.enableEmailWhitelist ? 'BAT' : 'TAT'}`),
      110,
      60
    );

    let yPos = 85;
    doc.setFontSize(12);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(30, 41, 59);
    doc.text(removeVietnameseTones('DANH SACH CAU TRA LOI CHI TIET'), 15, 80);

    filteredResponses.forEach((res, idx) => {
      if (yPos > 270) {
        doc.addPage();
        yPos = 20;
      }

      doc.setFillColor(255, 255, 255);
      doc.setDrawColor(241, 245, 249);
      doc.rect(15, yPos - 5, 180, 32, 'DF');

      doc.setFillColor(15, 118, 110);
      doc.rect(15, yPos - 5, 4, 32, 'F');

      doc.setFontSize(9);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(15, 23, 42);
      doc.text(removeVietnameseTones(`#${idx + 1}. Nguoi gui: ${res.email}`), 23, yPos + 1);

      doc.setFont('helvetica', 'normal');
      doc.setTextColor(100, 116, 139);
      doc.text(removeVietnameseTones(`Thoi gian: ${new Date(res.timestamp).toLocaleString('vi-VN')}`), 125, yPos + 1);

      let ansY = yPos + 7;
      let count = 0;
      Object.keys(res.answers).forEach((qTitle) => {
        if (count < 3) {
          doc.setTextColor(71, 85, 105);
          doc.setFont('helvetica', 'bold');
          const cleanQ = qTitle.length > 50 ? qTitle.substring(0, 50) + '...' : qTitle;
          doc.text(removeVietnameseTones(`- ${cleanQ}:`), 23, ansY);

          doc.setFont('helvetica', 'normal');
          doc.setTextColor(51, 65, 85);
          const val = res.answers[qTitle] || '';
          const cleanV = val.length > 60 ? val.substring(0, 60) + '...' : val;
          doc.text(removeVietnameseTones(`  ${cleanV}`), 25, ansY + 4);

          ansY += 7;
          count++;
        }
      });

      yPos += 36;
    });

    const pdfFileName = removeVietnameseTones(
      `Bao_cao_GoogleForm_${form.id.substring(0, 6)}_${new Date().toISOString().slice(0, 10)}.pdf`
    ).replace(/\s+/g, '_');
    doc.save(pdfFileName);
  };

  const handleExportExcel = () => {
    const sheetHeaders = ['STT', ...(headers || [])];

    const sheetRows = filteredResponses.map((res, idx) => {
      if (res.rowValues && res.rowValues.length > 0) {
        return [idx + 1, ...res.rowValues];
      }
      return [
        idx + 1,
        ...(headers || []).map((header, hIdx) => {
          if (hIdx === timestampIdx) return res.timestamp;
          if (header === 'Email' || header === 'Người gửi' || header === 'Username') return res.email;
          return res.answers[header] || '';
        }),
      ];
    });

    const data = [sheetHeaders, ...sheetRows];
    const worksheet = XLSX.utils.aoa_to_sheet(data);

    const maxColWidths = sheetHeaders.map((header, colIdx) => {
      let maxLength = String(header || '').length;
      sheetRows.forEach((row) => {
        const val = row[colIdx];
        if (val !== undefined && val !== null) {
          maxLength = Math.max(maxLength, String(val).length);
        }
      });
      return { wch: Math.min(Math.max(maxLength + 3, 10), 65) };
    });
    worksheet['!cols'] = maxColWidths;

    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Phản hồi');

    const rawFileName = `Bao_cao_Excel_Form_${form.title}_${new Date().toISOString().slice(0, 10)}.xlsx`;
    const excelFileName = removeVietnameseTones(rawFileName).replace(/\s+/g, '_');
    XLSX.writeFile(workbook, excelFileName);
  };

  const selectedDetails = selectedToDelete
    ? (() => {
        const res = filteredResponses.find((r) => r.responseId === selectedToDelete.id);
        if (res) {
          return getRowMainDetails(res.rowValues, headers, res.timestamp, res.email);
        }
        return { name: selectedToDelete.email, date: selectedToDelete.timestamp, dept: '-' };
      })()
    : null;

  return (
    <div className="space-y-5 pb-16">
      {/* Top Action Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="min-h-[42px] inline-flex items-center gap-2 text-[#64748B] hover:text-[#0F766E] font-semibold text-xs sm:text-sm transition-colors self-start cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" />
          <span>Quay lại danh sách biểu mẫu</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onRefresh}
            className="min-h-[40px] flex items-center gap-1.5 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2 text-xs font-semibold text-[#172B3A] transition-colors cursor-pointer"
          >
            <RefreshCw className="h-4 w-4 text-[#0F766E]" />
            <span>Đồng bộ dữ liệu</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="min-h-[40px] flex items-center gap-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            <FileSpreadsheet className="h-4 w-4" />
            <span>Xuất Excel</span>
          </button>

          <button
            type="button"
            onClick={handleExportPDF}
            className="min-h-[40px] flex items-center gap-1.5 bg-[#2563EB] hover:bg-blue-700 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
          >
            <Download className="h-4 w-4" />
            <span>Xuất PDF</span>
          </button>

          {selectedDetailsToBulkDelete.length > 0 && (
            <button
              type="button"
              onClick={() => setShowBulkDeleteConfirm(true)}
              disabled={isDeleting}
              className="min-h-[40px] flex items-center gap-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer"
            >
              <Trash2 className="h-4 w-4" />
              <span>Xóa đã chọn ({selectedDetailsToBulkDelete.length})</span>
            </button>
          )}

          {responses.length > 0 && (
            <button
              type="button"
              onClick={() => setShowAllClearConfirm(true)}
              disabled={isDeletingAll}
              className="min-h-[40px] flex items-center gap-1.5 bg-red-50 hover:bg-red-100 border border-red-200 text-red-700 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50"
            >
              <Trash2 className="h-4 w-4" />
              <span>{isDeletingAll ? 'Đang xóa...' : 'Xóa toàn bộ'}</span>
            </button>
          )}
        </div>
      </div>

      {/* Form Details Header Card */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-[var(--shadow-card)] text-left">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1.5 min-w-0">
            <span className="inline-block text-[11px] font-semibold bg-[#F0FDFA] text-[#0F766E] px-2.5 py-0.5 rounded-md border border-[#CCFBF1]">
              Danh sách phản hồi
            </span>
            <h2 className="font-display font-bold text-xl sm:text-2xl text-[#172B3A] leading-snug break-words">
              {form.title}
            </h2>
            <p className="text-[#64748B] text-xs sm:text-sm max-w-2xl leading-relaxed">
              {form.description || 'Chưa có mô tả chi tiết cho biểu mẫu này.'}
            </p>
          </div>

          <div className="flex items-center justify-around sm:justify-start gap-4 bg-[#F8FAFC] p-3.5 sm:p-4 rounded-xl shrink-0 border border-slate-200">
            <div className="text-center px-3">
              <span className="block text-2xl font-display font-bold tabular-nums text-[#172B3A]">
                {responses.length}
              </span>
              <span className="text-xs text-[#64748B] font-medium block mt-0.5">Tổng bản ghi</span>
            </div>
            <div className="h-9 w-px bg-slate-200" />
            <div className="text-center px-3">
              <span className="block text-2xl font-display font-bold tabular-nums text-[#0F766E]">
                {filteredResponses.length}
              </span>
              <span className="text-xs text-[#64748B] font-medium block mt-0.5">Đang hiển thị</span>
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3.5 sm:p-4 shadow-[var(--shadow-card)] flex flex-col md:flex-row gap-3">
        <div className="relative flex-1 min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 h-4 w-4 pointer-events-none" />
          <input
            type="text"
            placeholder="Tìm nhiều từ khóa cùng lúc bằng dấu ';' hoặc ',' (VD: khoa nội ; nguyen van a)"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full min-h-[42px] pl-10 pr-8 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl focus:outline-none focus:border-[#0F766E] bg-[#F8FAFC] focus:bg-white text-[#172B3A] font-medium transition-colors"
          />
          {searchTerm && (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-[#172B3A] rounded-md cursor-pointer"
              aria-label="Xóa từ khóa tìm kiếm"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>

        <div className="w-full md:w-[230px]">
          <select
            value={filterEmail}
            onChange={(e) => setFilterEmail(e.target.value)}
            className="w-full min-h-[42px] px-3.5 py-2 text-xs sm:text-sm border border-slate-200 rounded-xl bg-[#F8FAFC] hover:bg-white focus:bg-white outline-none text-[#172B3A] font-medium cursor-pointer"
          >
            <option value="">Tất cả người gửi / Email</option>
            {uniqueEmails.map((email) => (
              <option key={email} value={email}>
                {email}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setSortOrder(sortOrder === 'desc' ? 'asc' : 'desc')}
          className="min-h-[42px] flex items-center justify-center gap-2 border border-slate-200 py-2 px-4 rounded-xl text-xs sm:text-sm bg-[#F8FAFC] hover:bg-white transition-colors text-[#172B3A] font-semibold shrink-0 cursor-pointer"
        >
          <ArrowUpDown className="h-4 w-4 text-[#0F766E]" />
          <span>Thời gian: {sortOrder === 'desc' ? 'Mới nhất' : 'Cũ nhất'}</span>
        </button>
      </div>

      {/* Responses Container */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-[var(--shadow-card)] overflow-hidden text-left">
        {/* Select All & View Switcher */}
        <div className="px-4 sm:px-5 py-3.5 bg-[#F8FAFC] border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="min-h-[36px] flex items-center gap-2.5 text-xs sm:text-sm font-semibold text-[#172B3A] cursor-pointer select-none">
              <input
                type="checkbox"
                checked={
                  filteredResponses.length > 0 &&
                  filteredResponses.every((r) => selectedIds.includes(r.responseId))
                }
                onChange={handleToggleSelectAll}
                className="h-4 w-4 rounded border-slate-300 text-[#0F766E] accent-[#0F766E] cursor-pointer"
              />
              <span className="tabular-nums">Chọn tất cả ({filteredResponses.length})</span>
            </label>

            {selectedDetailsToBulkDelete.length > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBulkDeleteConfirm(true)}
                  disabled={isDeleting}
                  className="min-h-[36px] inline-flex items-center gap-1.5 bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Xóa ({selectedDetailsToBulkDelete.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSelectedIds([])}
                  disabled={isDeleting}
                  className="min-h-[36px] inline-flex items-center gap-1 bg-white hover:bg-slate-100 border border-slate-200 text-[#64748B] rounded-lg px-2.5 py-1.5 text-xs font-semibold cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>Bỏ chọn</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center p-1 bg-slate-200/70 rounded-xl gap-1 select-none shrink-0">
            <button
              type="button"
              onClick={() => setViewMode('simple')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'simple'
                  ? 'bg-white text-[#0F766E] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B3A]'
              }`}
            >
              Chế độ rút gọn
            </button>
            <button
              type="button"
              onClick={() => setViewMode('full')}
              className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                viewMode === 'full'
                  ? 'bg-white text-[#0F766E] shadow-xs'
                  : 'text-[#64748B] hover:text-[#172B3A]'
              }`}
            >
              Bảng biểu đầy đủ
            </button>
          </div>
        </div>

        {filteredResponses.length === 0 ? (
          <div className="text-center py-16 px-4 space-y-2">
            <Search className="h-9 w-9 text-slate-300 mx-auto" />
            <p className="text-[#172B3A] text-sm font-bold">Không tìm thấy bản ghi phù hợp</p>
            <p className="text-xs text-[#64748B]">
              Hãy điều chỉnh từ khóa tìm kiếm hoặc bộ lọc để xem các phản hồi khác.
            </p>
          </div>
        ) : (
          <>
            {/* Simple Mode */}
            {viewMode === 'simple' && (
              <div className="p-3.5 sm:p-4 space-y-2.5">
                {paginatedResponses.map((res, idxOnPage) => {
                  const index = pageStartIndex + idxOnPage;
                  const actualRowIdx =
                    res.originalIndex !== undefined
                      ? res.originalIndex
                      : rawRows.findIndex((row) => row[0] === res.timestamp && (row[1] || 'Ẩn danh') === res.email);

                  const scoreVal = res.rowValues?.[scoreIdx] || '-';
                  const evaluatorVal = res.rowValues?.[evaluatorIdx] || '-';
                  const evaluatedVal = res.rowValues?.[evaluatedIdx] || '-';
                  const timestampVal = res.rowValues?.[timestampIdx] || res.timestamp;
                  const evalTimeVal = res.rowValues?.[evalTimeIdx] || '-';
                  const isSelected = selectedIds.includes(res.responseId);

                  return (
                    <div
                      key={res.responseId || index}
                      className={`grid grid-cols-1 md:grid-cols-12 items-center p-3.5 sm:p-4 transition-colors rounded-xl border gap-3.5 ${
                        isSelected
                          ? 'border-[#0F766E] bg-[#F0FDFA]/50'
                          : 'border-slate-200 bg-white hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {/* Col 1: Checkbox + STT + Score + Evaluated Person */}
                      <div className="md:col-span-5 flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => {}}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleSelectItem(res.responseId, index, e.shiftKey);
                          }}
                          aria-label={`Chọn bản ghi số ${index + 1}`}
                          className="h-4.5 w-4.5 rounded border-slate-300 text-[#0F766E] accent-[#0F766E] cursor-pointer shrink-0"
                        />

                        <span className="font-mono tabular-nums text-xs font-bold text-[#64748B] bg-slate-100 rounded-lg w-7 h-7 flex items-center justify-center shrink-0">
                          {index + 1}
                        </span>

                        <div className="bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] font-mono tabular-nums font-bold px-2.5 py-1 rounded-lg text-center min-w-[68px] shrink-0">
                          <span className="text-[10px] block text-[#64748B] font-sans font-medium leading-none mb-0.5">
                            Điểm
                          </span>
                          <span className="text-xs leading-none">{scoreVal}</span>
                        </div>

                        <div className="min-w-0 flex-1">
                          <span className="text-[11px] text-[#64748B] font-medium block">
                            Nhân viên được đánh giá
                          </span>
                          <p className="font-semibold text-[#172B3A] text-sm truncate" title={evaluatedVal}>
                            {normalizeEmailOrName(evaluatedVal)}
                          </p>
                        </div>
                      </div>

                      {/* Col 2: Evaluator */}
                      <div className="md:col-span-2 min-w-0">
                        <span className="text-[11px] text-[#64748B] font-medium block">Người đánh giá</span>
                        <span className="text-[#172B3A] font-medium text-xs flex items-center gap-1.5 mt-0.5">
                          <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span className="truncate">{normalizeEmailOrName(evaluatorVal)}</span>
                        </span>
                      </div>

                      {/* Col 3: Submission Timestamp */}
                      <div className="md:col-span-2 min-w-0">
                        <span className="text-[11px] text-[#64748B] font-medium block">Dấu thời gian</span>
                        <span className="text-[#64748B] font-mono tabular-nums text-xs flex items-center gap-1.5 mt-0.5">
                          <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />
                          <span>{formatDisplayDate(timestampVal)}</span>
                        </span>
                      </div>

                      {/* Col 4: Evaluation Date */}
                      <div className="md:col-span-2 min-w-0">
                        <span className="text-[11px] text-[#64748B] font-medium block">Ngày đánh giá</span>
                        <span className="text-[#0F766E] font-mono tabular-nums font-semibold text-xs flex items-center gap-1.5 mt-0.5">
                          <Calendar className="h-3.5 w-3.5 shrink-0" />
                          <span>{formatDisplayDate(evalTimeVal)}</span>
                        </span>
                      </div>

                      {/* Col 5: Delete */}
                      <div className="md:col-span-1 flex items-center justify-end border-t md:border-t-0 pt-2.5 md:pt-0 border-slate-100">
                        <button
                          type="button"
                          onClick={() => handleOpenConfirm(res.responseId, res.email, res.timestamp, actualRowIdx)}
                          className="w-10 h-10 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-xl transition-colors cursor-pointer"
                          title="Xóa phản hồi vĩnh viễn"
                          aria-label={`Xóa phản hồi số ${index + 1}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Full View (Desktop Table + Mobile Cards) */}
            {viewMode === 'full' && (
              <>
                <div className="hidden md:block overflow-x-auto w-full">
                  <table className="min-w-full divide-y divide-slate-200 table-auto text-left">
                    <thead className="bg-[#F8FAFC]">
                      <tr>
                        <th scope="col" className="w-[46px] px-4 py-3.5 text-center">
                          <input
                            type="checkbox"
                            checked={
                              filteredResponses.length > 0 &&
                              filteredResponses.every((r) => selectedIds.includes(r.responseId))
                            }
                            onChange={handleToggleSelectAll}
                            aria-label="Chọn tất cả trong bảng"
                            className="h-4 w-4 rounded border-slate-300 text-[#0F766E] accent-[#0F766E] cursor-pointer"
                          />
                        </th>
                        <th scope="col" className="w-[64px] px-4 py-3.5 text-xs font-semibold text-[#64748B] text-center">
                          STT
                        </th>

                        {focusedCols.map((col, i) => (
                          <th
                            key={i}
                            scope="col"
                            className={`px-5 py-3.5 text-xs font-semibold text-[#64748B] truncate min-w-[130px] ${
                              col.key === 'score' ? 'text-center' : ''
                            }`}
                          >
                            {col.title}
                          </th>
                        ))}

                        <th scope="col" className="w-[96px] px-4 py-3.5 text-xs font-semibold text-[#64748B] text-center">
                          Thao tác
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-[#172B3A] text-xs sm:text-[13px]">
                      {paginatedResponses.map((res, idxOnPage) => {
                        const index = pageStartIndex + idxOnPage;
                        const actualRowIdx =
                          res.originalIndex !== undefined
                            ? res.originalIndex
                            : rawRows.findIndex(
                                (row) => row[0] === res.timestamp && (row[1] || 'Ẩn danh') === res.email
                              );
                        const isSelected = selectedIds.includes(res.responseId);

                        return (
                          <tr
                            key={res.responseId || index}
                            className={`transition-colors ${
                              isSelected ? 'bg-[#F0FDFA]/60' : 'hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <td className="px-4 py-3.5 text-center">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  handleToggleSelectItem(res.responseId, index, e.shiftKey);
                                }}
                                aria-label={`Chọn dòng ${index + 1}`}
                                className="h-4 w-4 rounded border-slate-300 text-[#0F766E] accent-[#0F766E] cursor-pointer"
                              />
                            </td>
                            <td className="px-4 py-3.5 text-center text-[#64748B] font-mono tabular-nums font-semibold text-xs">
                              {index + 1}
                            </td>

                            {focusedCols.map((col, i) => {
                              const val = res.rowValues?.[col.index] || '';
                              const displayVal =
                                col.key === 'evalTime' || col.key === 'timestamp' ? formatDisplayDate(val) : val;

                              return (
                                <td
                                  key={i}
                                  className={`px-5 py-3.5 truncate max-w-[240px] ${
                                    col.key === 'score'
                                      ? 'text-center'
                                      : col.key === 'evaluated'
                                      ? 'font-semibold text-[#172B3A]'
                                      : 'text-[#64748B]'
                                  }`}
                                >
                                  {col.key === 'score' ? (
                                    <span className="inline-block bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] font-mono tabular-nums font-bold px-2.5 py-1 rounded-lg text-xs">
                                      {val || '-'}
                                    </span>
                                  ) : (
                                    <span className="flex items-center gap-1.5 truncate">
                                      {col.key === 'timestamp' && <Clock className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                                      {col.key === 'evalTime' && (
                                        <Calendar className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                                      )}
                                      {col.key === 'evaluator' && <User className="h-3.5 w-3.5 text-slate-400 shrink-0" />}
                                      <span
                                        className={`truncate ${
                                          col.key === 'timestamp' || col.key === 'evalTime'
                                            ? 'font-mono tabular-nums text-xs'
                                            : ''
                                        }`}
                                      >
                                        {col.key === 'evaluator' || col.key === 'evaluated'
                                          ? normalizeEmailOrName(displayVal)
                                          : displayVal || '-'}
                                      </span>
                                    </span>
                                  )}
                                </td>
                              );
                            })}

                            <td className="px-4 py-3.5 text-center">
                              <button
                                type="button"
                                onClick={() => handleOpenConfirm(res.responseId, res.email, res.timestamp, actualRowIdx)}
                                className="w-9 h-9 inline-flex items-center justify-center text-red-600 hover:bg-red-50 rounded-lg transition-colors cursor-pointer"
                                title="Xóa phản hồi vĩnh viễn"
                                aria-label={`Xóa dòng ${index + 1}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {/* Mobile Single-Column Cards (Clean selection state without border-l-4) */}
                <div className="block md:hidden divide-y divide-slate-200">
                  {paginatedResponses.map((res, idxOnPage) => {
                    const index = pageStartIndex + idxOnPage;
                    const actualRowIdx =
                      res.originalIndex !== undefined
                        ? res.originalIndex
                        : rawRows.findIndex((row) => row[0] === res.timestamp && (row[1] || 'Ẩn danh') === res.email);

                    const scoreVal = res.rowValues?.[scoreIdx] || '-';
                    const evaluatorVal = res.rowValues?.[evaluatorIdx] || '-';
                    const evaluatedVal = res.rowValues?.[evaluatedIdx] || '-';
                    const timestampVal = res.rowValues?.[timestampIdx] || res.timestamp;
                    const evalTimeVal = res.rowValues?.[evalTimeIdx] || '-';
                    const isSelected = selectedIds.includes(res.responseId);

                    return (
                      <div
                        key={res.responseId || index}
                        className={`p-4 space-y-3 transition-colors ${
                          isSelected ? 'bg-[#F0FDFA]/60 ring-1 ring-inset ring-[#14B8A6]' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2.5 min-w-0">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {}}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleSelectItem(res.responseId, index, e.shiftKey);
                              }}
                              aria-label={`Chọn thẻ ${index + 1}`}
                              className="h-4.5 w-4.5 rounded border-slate-300 text-[#0F766E] accent-[#0F766E] cursor-pointer shrink-0"
                            />
                            <span className="text-xs font-mono tabular-nums font-bold text-[#64748B] bg-slate-100 rounded-md px-2 py-0.5 shrink-0">
                              #{index + 1}
                            </span>
                            <span className="text-xs font-semibold text-[#172B3A] flex items-center gap-1 min-w-0">
                              <Mail className="h-3.5 w-3.5 text-[#0F766E] shrink-0" />
                              <span className="truncate">{normalizeEmailOrName(res.email)}</span>
                            </span>
                          </div>

                          <button
                            type="button"
                            onClick={() => handleOpenConfirm(res.responseId, res.email, res.timestamp, actualRowIdx)}
                            className="w-10 h-10 flex items-center justify-center text-red-600 hover:bg-red-50 rounded-xl shrink-0 cursor-pointer"
                            aria-label={`Xóa phản hồi ${index + 1}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>

                        <div className="bg-[#F8FAFC] rounded-xl p-3 border border-slate-200 space-y-2.5">
                          <div className="grid grid-cols-3 gap-2 border-b border-slate-200/80 pb-2.5">
                            <div>
                              <p className="text-[11px] font-medium text-[#64748B]">Điểm số</p>
                              <span className="inline-block bg-[#F0FDFA] border border-[#CCFBF1] text-[#0F766E] font-mono tabular-nums font-bold px-2 py-0.5 rounded-md text-xs mt-1">
                                {scoreVal || '-'}
                              </span>
                            </div>
                            <div className="text-center">
                              <p className="text-[11px] font-medium text-[#64748B]">Dấu thời gian</p>
                              <p className="text-xs text-[#172B3A] font-mono tabular-nums mt-1 truncate">
                                {formatDisplayDate(timestampVal)}
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-[11px] font-medium text-[#64748B]">Ngày đánh giá</p>
                              <p className="text-xs text-[#0F766E] font-mono tabular-nums font-semibold mt-1 truncate">
                                {formatDisplayDate(evalTimeVal)}
                              </p>
                            </div>
                          </div>

                          <div>
                            <p className="text-[11px] font-medium text-[#64748B]">Nhân viên được đánh giá</p>
                            <p className="text-xs font-semibold text-[#172B3A] mt-0.5 break-words">
                              {normalizeEmailOrName(evaluatedVal) || '-'}
                            </p>
                          </div>

                          <div>
                            <p className="text-[11px] font-medium text-[#64748B]">Người đánh giá</p>
                            <p className="text-xs text-[#172B3A] font-medium mt-0.5 flex items-center gap-1.5">
                              <User className="h-3.5 w-3.5 text-[#64748B] shrink-0" />
                              <span className="truncate">{normalizeEmailOrName(evaluatorVal) || '-'}</span>
                            </p>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
            {/* Pagination Footer */}
            {filteredResponses.length > 0 && (
              <div className="px-4 sm:px-5 py-3.5 bg-[#F8FAFC] border-t border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#64748B]">
                  <span className="tabular-nums">
                    Hiển thị{' '}
                    <strong className="text-[#172B3A]">
                      {pageStartIndex + 1}–{Math.min(pageStartIndex + paginatedResponses.length, filteredResponses.length)}
                    </strong>{' '}
                    trên <strong className="text-[#172B3A]">{filteredResponses.length}</strong> bản ghi
                  </span>
                  <span className="text-slate-300" aria-hidden="true">·</span>
                  <label className="inline-flex items-center gap-1.5">
                    <span>Mỗi trang:</span>
                    <select
                      value={pageSize}
                      onChange={(e) => setPageSize(Number(e.target.value))}
                      className="min-h-[34px] px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-[#172B3A] cursor-pointer outline-none"
                    >
                      <option value={25}>25</option>
                      <option value={50}>50</option>
                      <option value={100}>100</option>
                      <option value={0}>Tất cả</option>
                    </select>
                  </label>
                </div>

                {totalPages > 1 && (
                  <div className="flex items-center justify-between sm:justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                      disabled={safeCurrentPage <= 1}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <ChevronLeft className="h-3.5 w-3.5" />
                      <span>Trước</span>
                    </button>
                    <span className="text-xs font-mono tabular-nums font-semibold text-[#172B3A] px-2">
                      Trang {safeCurrentPage} / {totalPages}
                    </span>
                    <button
                      type="button"
                      onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                      disabled={safeCurrentPage >= totalPages}
                      className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-[#172B3A] inline-flex items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                    >
                      <span>Sau</span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>

      {/* Sync Info Notice */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 flex gap-3.5 items-start shadow-[var(--shadow-card)] text-left">
        <Info className="h-5 w-5 text-[#2563EB] shrink-0 mt-0.5" />
        <div className="space-y-1">
          <h4 className="text-sm font-bold text-[#172B3A]">Cơ chế đồng bộ xóa phản hồi trên Google Sheets &amp; Forms</h4>
          <p className="text-xs text-[#64748B] leading-relaxed">
            Hệ thống xóa trực tiếp dòng dữ liệu trên tệp Google Sheets liên kết và đồng thời gửi lệnh dọn phản hồi tương ứng trong Google Forms thông qua Google Apps Script Web App nếu đã được cấu hình.
          </p>
        </div>
      </div>

      {/* Compact Sticky Floating Bulk Action Bar */}
      {selectedDetailsToBulkDelete.length > 0 && !showBulkDeleteConfirm && (
        <div className="fixed bottom-3 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-1.5rem)] max-w-2xl animate-in">
          <div className="bg-[#101B2D] text-white rounded-2xl shadow-xl border border-slate-700 px-3.5 py-2.5 flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex items-center justify-center bg-[#0F766E] text-white font-mono tabular-nums font-bold text-xs h-7 min-w-[28px] px-2 rounded-lg shrink-0">
                {selectedDetailsToBulkDelete.length}
              </span>
              <div className="text-left min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  Đã chọn {selectedDetailsToBulkDelete.length} phản hồi
                </p>
                <p className="hidden sm:block text-[11px] text-slate-300 truncate">
                  Giữ Shift khi tích để chọn nhanh nhiều dòng liên tiếp
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                disabled={isDeleting}
                className="min-h-[38px] px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 rounded-xl text-xs font-semibold cursor-pointer"
              >
                Bỏ chọn
              </button>
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(true)}
                disabled={isDeleting}
                className="min-h-[38px] flex items-center gap-1.5 px-3.5 py-1.5 bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-semibold cursor-pointer"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Xóa ({selectedDetailsToBulkDelete.length})</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Bulk Delete Confirm Modal */}
      {showBulkDeleteConfirm && selectedDetailsToBulkDelete.length > 0 && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 select-none"
          role="dialog"
          aria-modal="true"
        >
          <div className="fixed inset-0 bg-[#101B2D]/60 backdrop-blur-3xs" onClick={() => setShowBulkDeleteConfirm(false)} />

          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-lg w-full relative z-10 flex flex-col max-h-90dvh-safe overflow-hidden animate-in">
            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto text-left">
              <div className="flex items-center gap-3 text-red-600">
                <div className="p-2.5 bg-red-50 rounded-xl border border-red-100 shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <h3 className="font-display font-bold text-base text-[#172B3A]">
                  Xác nhận xóa {selectedDetailsToBulkDelete.length} phản hồi đã chọn
                </h3>
              </div>

              <div className="text-[#64748B] text-xs leading-relaxed space-y-3">
                <p>
                  Vui lòng kiểm tra danh sách {selectedDetailsToBulkDelete.length} phản hồi chuẩn bị xóa vĩnh viễn:
                </p>

                <div className="bg-[#F8FAFC] rounded-xl p-2 border border-slate-200 max-h-48 overflow-y-auto space-y-2 scrollbar-thin">
                  {selectedDetailsToBulkDelete.map((item, i) => (
                    <div
                      key={item.responseId}
                      className="bg-white p-3 rounded-lg border border-slate-200/80 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <p className="font-semibold text-[#172B3A] text-xs truncate">
                          {i + 1}. {item.name || 'Ẩn danh'}{' '}
                          <span className="font-mono tabular-nums text-[11px] text-[#64748B] bg-slate-100 px-1.5 py-0.5 rounded ml-1">
                            Hàng {item.rowIndex + 2}
                          </span>
                        </p>
                        <p className="text-[11px] text-[#64748B] truncate">Khoa/Bộ phận: {item.dept || '-'}</p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[11px] font-semibold text-[#0F766E] font-mono tabular-nums">
                          {formatDisplayDate(item.timestamp)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>

                <p className="text-red-700 font-semibold bg-red-50 p-3 rounded-xl border border-red-200 text-xs text-center">
                  Cảnh báo: Thao tác xóa hàng loạt trên Google Sheets và Google Form không thể hoàn tác.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 sm:px-6 bg-[#F8FAFC] border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => setShowBulkDeleteConfirm(false)}
                disabled={isDeleting}
                className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-100 border border-slate-300 text-[#172B3A] rounded-xl text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmBulkDelete}
                disabled={isDeleting}
                className="min-h-[44px] px-5 py-2.5 bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>Đang xóa...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    <span>Xác nhận xóa hàng loạt</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Single Delete Confirm Modal */}
      {showConfirm && selectedToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="fixed inset-0 bg-[#101B2D]/60 backdrop-blur-3xs" onClick={() => setShowConfirm(false)} />

          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full relative z-10 overflow-hidden animate-in">
            <div className="p-5 sm:p-6 space-y-4 text-left">
              <div className="flex items-center gap-3 text-red-600">
                <div className="p-2.5 bg-red-50 rounded-xl border border-red-100 shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <h3 className="font-display font-bold text-base text-[#172B3A]">
                  Xác nhận xóa phản hồi vĩnh viễn
                </h3>
              </div>

              <div className="text-[#64748B] text-xs leading-relaxed space-y-3">
                <p>Vui lòng xác minh thông tin phản hồi trước khi xóa khỏi Google Sheets:</p>
                <div className="bg-[#F8FAFC] rounded-xl p-3.5 border border-slate-200 space-y-1.5 text-xs text-[#172B3A]">
                  <p>
                    <strong className="text-[#64748B]">Nhân viên được đánh giá:</strong> {selectedDetails?.name}
                  </p>
                  <p>
                    <strong className="text-[#64748B]">Khoa - Bộ phận:</strong> {selectedDetails?.dept}
                  </p>
                  <p>
                    <strong className="text-[#64748B]">Ngày đánh giá:</strong>{' '}
                    <span className="font-mono tabular-nums">
                      {selectedDetails ? formatDisplayDate(selectedDetails.date) : ''}
                    </span>
                  </p>
                  <p className="font-mono tabular-nums text-[11px] text-[#64748B]">
                    Dòng Google Sheets: Hàng số {selectedToDelete.rowIndex + 2}
                  </p>
                </div>
                <p className="text-red-700 font-semibold bg-red-50 p-3 rounded-xl border border-red-200">
                  Thao tác này không thể hoàn tác. Dòng dữ liệu trên Google Sheets sẽ bị xóa bỏ.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 sm:px-6 bg-[#F8FAFC] border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-100 border border-slate-300 text-[#172B3A] rounded-xl text-xs font-semibold cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="min-h-[44px] px-5 py-2.5 bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {isDeleting ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>Đang xóa...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    <span>Xác nhận xóa</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete All Confirm Modal */}
      {showAllClearConfirm && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="fixed inset-0 bg-[#101B2D]/60 backdrop-blur-3xs" onClick={() => setShowAllClearConfirm(false)} />

          <div className="bg-white rounded-t-2xl sm:rounded-2xl border border-slate-200 shadow-2xl max-w-md w-full relative z-10 overflow-hidden animate-in">
            <div className="p-5 sm:p-6 space-y-4 text-left">
              <div className="flex items-center gap-3 text-red-600">
                <div className="p-2.5 bg-red-50 rounded-xl border border-red-100 shrink-0">
                  <AlertTriangle className="h-5 w-5" />
                </div>
                <h3 className="font-display font-bold text-base text-[#172B3A]">
                  Xác nhận xóa toàn bộ phản hồi
                </h3>
              </div>

              <div className="text-[#64748B] text-xs leading-relaxed space-y-3">
                <div className="bg-[#F8FAFC] rounded-xl p-3.5 border border-slate-200 space-y-1.5 text-xs text-[#172B3A]">
                  <p>
                    <strong className="text-[#64748B]">Biểu mẫu:</strong> {form.title}
                  </p>
                  <p>
                    <strong className="text-[#64748B]">Số lượng sẽ xóa:</strong>{' '}
                    <span className="font-bold text-red-600 tabular-nums">{responses.length} phản hồi</span>
                  </p>
                </div>
                <p>
                  Thao tác này xóa sạch toàn bộ các dòng phản hồi trên Google Sheets (giữ lại hàng tiêu đề) và đồng thời xóa trong Google Forms nếu đã kết nối Apps Script.
                </p>
                <p className="text-red-700 font-semibold bg-red-50 p-3 rounded-xl border border-red-200">
                  Cảnh báo: Dữ liệu sau khi xóa toàn bộ không thể khôi phục.
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 sm:px-6 bg-[#F8FAFC] border-t border-slate-200 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowAllClearConfirm(false)}
                className="min-h-[44px] px-4 py-2.5 bg-white hover:bg-slate-100 border border-slate-300 text-[#172B3A] rounded-xl text-xs font-semibold cursor-pointer"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmClearAll}
                disabled={isDeletingAll}
                className="min-h-[44px] px-5 py-2.5 bg-red-600 hover:bg-red-700 disabled:bg-slate-300 text-white rounded-xl text-xs font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {isDeletingAll ? (
                  <>
                    <RefreshCw className="h-4 w-4 animate-spin" />
                    <span>Đang xóa...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="h-4 w-4" />
                    <span>Xác nhận xóa sạch</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
