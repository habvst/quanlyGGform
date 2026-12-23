/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  CollectedFormDataset,
  NormalizedHospitalResponse,
} from './hospitalAnalyticsTypes';
import {
  deleteSheetRows,
  getFormResponsesAll,
  getLinkedSheetDataFull,
} from './googleApi';

export interface FormDeleteSummary {
  formId: string;
  formTitle: string;
  linkedSheetId: string | null;
  requestedCount: number;
  sheetDeletedCount: number;
  formDeletedCount: number;
  failedCount: number;
  status: 'full_success' | 'sheet_only' | 'partial' | 'failed';
  note: string;
  failedItems: Array<{ uid: string; label: string; reason: string }>;
}

export interface BatchDeleteReport {
  totalRequested: number;
  totalSheetDeleted: number;
  totalFormDeleted: number;
  totalFailed: number;
  deletedUids: string[];
  deletedByForm: Record<string, number>;
  failedUids: string[];
  appsScriptConfigured: boolean;
  formSummaries: FormDeleteSummary[];
  executedAt: string;
}

export interface BatchDeleteProgress {
  currentFormIndex: number;
  totalForms: number;
  currentFormTitle: string;
  completedResponses: number;
  totalResponses: number;
}

const normHeader = (h: string): string =>
  (h || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .trim();

const normCell = (v: string): string => (v ?? '').toString().replace(/\s+/g, ' ').trim();

const isRealFormResponseId = (id?: string): boolean => {
  if (!id) return false;
  return (
    !id.startsWith('sheet_') &&
    !id.startsWith('cached_') &&
    !id.startsWith('form_') &&
    id.trim().length > 0
  );
};

const describeResponse = (r: NormalizedHospitalResponse): string => {
  const parts = [
    r.submittedAtRaw || '',
    r.respondentEmail || r.employee || r.evaluator || '',
    r.departmentIdentified ? r.department : '',
  ].filter(Boolean);
  return parts.join(' • ') || r.responseId || r.uid;
};

function findTimestampColIndex(headers: string[]): number {
  return headers.findIndex((h) => {
    const nh = normHeader(h);
    return nh.includes('dau thoi gian') || nh.includes('timestamp') || nh.includes('thoi gian gui');
  });
}

function findEmailColIndex(headers: string[]): number {
  return headers.findIndex((h) => normHeader(h).includes('email'));
}

function parseTimestampEpochSeconds(raw: string): number | null {
  const trimmed = (raw || '').trim();
  if (!trimmed) return null;
  const iso = Date.parse(trimmed);
  if (!Number.isNaN(iso)) return Math.floor(iso / 1000);
  // Support Vietnamese format dd/MM/yyyy HH:mm(:ss)
  const m = trimmed.match(
    /^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})(?:[ T]+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/
  );
  if (m) {
    const d = Number(m[1]);
    const mo = Number(m[2]) - 1;
    const y = Number(m[3]);
    const hh = Number(m[4] || 0);
    const mm = Number(m[5] || 0);
    const ss = Number(m[6] || 0);
    const parsed = Date.UTC(y, mo, d, hh - 7, mm, ss);
    if (!Number.isNaN(parsed)) return Math.floor(parsed / 1000);
  }
  return null;
}

function timestampsMatch(a: string, b: string): boolean {
  const na = normCell(a);
  const nb = normCell(b);
  if (!na && !nb) return true;
  if (!na || !nb) return false;
  if (na === nb) return true;
  const sa = parseTimestampEpochSeconds(na);
  const sb = parseTimestampEpochSeconds(nb);
  if (sa !== null && sb !== null) {
    return Math.abs(sa - sb) <= 2; // tolerate minor formatting / second rounding
  }
  return false;
}

/**
 * Strictly match a NormalizedHospitalResponse against live Google Sheet rows.
 * Never guesses on partial mismatches — returns matching unclaimed 0-based row indices.
 */
function findExactLiveSheetRowMatches(
  liveHeaders: string[],
  liveRows: string[][],
  resp: NormalizedHospitalResponse,
  claimedIndices: Set<number>
): number[] {
  const tsCol = findTimestampColIndex(liveHeaders);
  const emailCol = findEmailColIndex(liveHeaders);

  const headerIdxMap = new Map<string, number>();
  liveHeaders.forEach((h, i) => {
    const key = normHeader(h);
    if (key && !headerIdxMap.has(key)) headerIdxMap.set(key, i);
  });

  // Collect exact comparable header->value pairs from answersByHeader
  const answerChecks: Array<{ colIdx: number; expected: string }> = [];
  Object.entries(resp.answersByHeader || {}).forEach(([h, val]) => {
    const key = normHeader(h);
    const colIdx = headerIdxMap.get(key);
    if (colIdx !== undefined && colIdx !== tsCol && colIdx !== emailCol) {
      answerChecks.push({ colIdx, expected: normCell(val) });
    }
  });

  const expectedEmail = normCell(resp.respondentEmail || '').toLowerCase();
  const matches: number[] = [];

  for (let i = 0; i < liveRows.length; i++) {
    if (claimedIndices.has(i)) continue;
    const row = liveRows[i];
    if (!Array.isArray(row) || row.every((c) => !normCell(c))) continue;

    // 1. Check timestamp when both sides have one
    if (tsCol >= 0 && resp.submittedAtRaw) {
      const liveTs = String(row[tsCol] ?? '');
      if (!timestampsMatch(liveTs, resp.submittedAtRaw)) continue;
    }

    // 2. Check email when both sides have one
    if (emailCol >= 0 && expectedEmail) {
      const liveEmail = normCell(String(row[emailCol] ?? '')).toLowerCase();
      if (liveEmail && liveEmail !== expectedEmail) continue;
    }

    // 3. Check exact answer cell equality
    let mismatch = false;
    let matchedNonEmpty = 0;
    for (const check of answerChecks) {
      const liveVal = normCell(String(row[check.colIdx] ?? ''));
      if (liveVal !== check.expected) {
        mismatch = true;
        break;
      }
      if (check.expected.length > 0) matchedNonEmpty += 1;
    }
    if (mismatch) continue;

    // Ensure at least timestamp OR non-empty answer cell anchored the match
    const hasTsAnchor = tsCol >= 0 && Boolean(resp.submittedAtRaw);
    if (!hasTsAnchor && matchedNonEmpty === 0) continue;

    matches.push(i);
  }

  return matches;
}

/**
 * Call Apps Script Web App proxy to delete one Google Form responseId.
 */
async function deleteSingleFormResponseViaAppsScript(
  appsScriptUrl: string,
  formId: string,
  responseId: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/apps-script-proxy', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        url: appsScriptUrl.trim(),
        payload: {
          action: 'delete_response',
          formId,
          responseId,
        },
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data?.status === 'error') {
      return {
        ok: false,
        error: data?.error || `Apps Script trả về HTTP ${res.status}`,
      };
    }
    return { ok: true };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Lỗi kết nối Apps Script proxy.' };
  }
}

/**
 * Execute safe, content-verified multi-form deletion across Google Sheets and (optionally) Google Forms.
 */
export async function executeBatchDeleteResponses(params: {
  token: string;
  items: NormalizedHospitalResponse[];
  datasetForms: CollectedFormDataset[];
  appsScriptUrl?: string;
  onProgress?: (progress: BatchDeleteProgress) => void;
}): Promise<BatchDeleteReport> {
  const { token, items, datasetForms, appsScriptUrl, onProgress } = params;
  const cleanScriptUrl = (appsScriptUrl || '').trim();
  const hasAppsScript = Boolean(cleanScriptUrl);

  const formMetaMap = new Map<string, CollectedFormDataset>();
  datasetForms.forEach((f) => formMetaMap.set(f.formId, f));

  // Group items by formId preserving order
  const groups = new Map<string, NormalizedHospitalResponse[]>();
  items.forEach((item) => {
    const list = groups.get(item.formId) || [];
    list.push(item);
    groups.set(item.formId, list);
  });

  const formEntries = Array.from(groups.entries());
  const deletedUids: string[] = [];
  const failedUids: string[] = [];
  const deletedByForm: Record<string, number> = {};
  const formSummaries: FormDeleteSummary[] = [];

  let totalSheetDeleted = 0;
  let totalFormDeleted = 0;
  let totalFailed = 0;
  let completedResponses = 0;

  for (let fIdx = 0; fIdx < formEntries.length; fIdx++) {
    const [formId, formItems] = formEntries[fIdx];
    const meta = formMetaMap.get(formId);
    const formTitle = meta?.title || formItems[0]?.formTitle || formId;
    const linkedSheetId = meta?.linkedSheetId || null;

    onProgress?.({
      currentFormIndex: fIdx + 1,
      totalForms: formEntries.length,
      currentFormTitle: formTitle,
      completedResponses,
      totalResponses: items.length,
    });

    const failedItems: Array<{ uid: string; label: string; reason: string }> = [];
    let sheetDeletedCount = 0;
    let formDeletedCount = 0;
    const formSucceededUids = new Set<string>();
    const formNoteParts: string[] = [];

    if (!linkedSheetId && !hasAppsScript) {
      formItems.forEach((it) => {
        failedItems.push({
          uid: it.uid,
          label: describeResponse(it),
          reason: 'Biểu mẫu chưa liên kết Google Sheets và chưa cấu hình Apps Script Web App.',
        });
        failedUids.push(it.uid);
      });
      totalFailed += formItems.length;
      formSummaries.push({
        formId,
        formTitle,
        linkedSheetId: null,
        requestedCount: formItems.length,
        sheetDeletedCount: 0,
        formDeletedCount: 0,
        failedCount: formItems.length,
        status: 'failed',
        note: 'Thiếu liên kết Google Sheets và Apps Script Web App.',
        failedItems,
      });
      completedResponses += formItems.length;
      continue;
    }

    // 1. Optional Google Forms deletion via Apps Script (when configured)
    let formApiResponseIdByUid = new Map<string, string>();
    if (hasAppsScript) {
      const itemsNeedingLookup = formItems.filter((it) => !isRealFormResponseId(it.responseId));
      formItems.forEach((it) => {
        if (isRealFormResponseId(it.responseId)) {
          formApiResponseIdByUid.set(it.uid, it.responseId);
        }
      });

      // Best-effort exact timestamp+email lookup when source came from Google Sheets
      if (itemsNeedingLookup.length > 0) {
        try {
          const allFormRes = await getFormResponsesAll(token, formId);
          const usedFormIds = new Set<string>();
          itemsNeedingLookup.forEach((it) => {
            const targetEmail = normCell(it.respondentEmail || '').toLowerCase();
            const candidates = allFormRes.responses.filter((fr) => {
              if (!fr.responseId || usedFormIds.has(fr.responseId)) return false;
              const tsMatch =
                timestampsMatch(fr.createTime, it.submittedAtRaw) ||
                timestampsMatch(fr.lastSubmittedTime, it.submittedAtRaw);
              if (!tsMatch) return false;
              if (targetEmail && fr.respondentEmail) {
                return normCell(fr.respondentEmail).toLowerCase() === targetEmail;
              }
              return true;
            });
            if (candidates.length === 1) {
              usedFormIds.add(candidates[0].responseId);
              formApiResponseIdByUid.set(it.uid, candidates[0].responseId);
            }
          });
        } catch {
          // Non-fatal; proceed with Google Sheets deletion
        }
      }

      let scriptErrCount = 0;
      let skippedNoIdCount = 0;
      for (const it of formItems) {
        const realId = formApiResponseIdByUid.get(it.uid);
        if (!realId) {
          skippedNoIdCount += 1;
          continue;
        }
        const delRes = await deleteSingleFormResponseViaAppsScript(cleanScriptUrl, formId, realId);
        if (delRes.ok) {
          formDeletedCount += 1;
          if (!linkedSheetId) {
            formSucceededUids.add(it.uid);
          }
        } else {
          scriptErrCount += 1;
          if (!linkedSheetId) {
            failedItems.push({
              uid: it.uid,
              label: describeResponse(it),
              reason: delRes.error || 'Lỗi xóa trên Google Forms.',
            });
          }
        }
      }
      if (skippedNoIdCount > 0) {
        formNoteParts.push(
          `${skippedNoIdCount} phản hồi chưa đối chiếu được responseId duy nhất trên Google Forms.`
        );
      }
      if (scriptErrCount > 0) {
        formNoteParts.push(`Lỗi xóa qua Apps Script: ${scriptErrCount} mục.`);
      }
    } else {
      formNoteParts.push('Chưa liên kết Apps Script — chỉ xóa trên Google Sheets.');
    }

    // 2. Content-verified Google Sheets deletion
    if (linkedSheetId) {
      try {
        const liveSheet = await getLinkedSheetDataFull(token, linkedSheetId, formTitle);
        const claimed = new Set<number>();
        const rowsToDelete: number[] = [];
        const matchedItems: NormalizedHospitalResponse[] = [];

        for (const it of formItems) {
          const candidates = findExactLiveSheetRowMatches(
            liveSheet.headers,
            liveSheet.rows,
            it,
            claimed
          );
          if (candidates.length >= 1) {
            const picked = candidates[0];
            claimed.add(picked);
            rowsToDelete.push(picked);
            matchedItems.push(it);
          } else if (!formSucceededUids.has(it.uid)) {
            failedItems.push({
              uid: it.uid,
              label: describeResponse(it),
              reason:
                'Không tìm thấy dòng khớp chính xác trên Google Sheets (có thể đã bị xóa hoặc chỉnh sửa).',
            });
          }
        }

        if (rowsToDelete.length > 0) {
          const ok = await deleteSheetRows(token, linkedSheetId, liveSheet.sheetTitle, rowsToDelete);
          if (ok) {
            sheetDeletedCount = rowsToDelete.length;
            matchedItems.forEach((it) => formSucceededUids.add(it.uid));
          } else {
            matchedItems.forEach((it) => {
              if (!formSucceededUids.has(it.uid)) {
                failedItems.push({
                  uid: it.uid,
                  label: describeResponse(it),
                  reason: 'Google Sheets API không xác nhận thao tác xóa dòng.',
                });
              }
            });
            formNoteParts.push('Google Sheets API trả về lỗi khi xóa dòng.');
          }
        }
      } catch (err: any) {
        const msg = err?.message || 'Không thể truy cập Google Sheets để xóa dòng.';
        formItems.forEach((it) => {
          if (!formSucceededUids.has(it.uid)) {
            failedItems.push({
              uid: it.uid,
              label: describeResponse(it),
              reason: msg,
            });
          }
        });
        formNoteParts.push(msg);
      }
    }

    // Reconcile per-form counts
    const formFailedUidSet = new Set(failedItems.map((fi) => fi.uid));
    formItems.forEach((it) => {
      if (formSucceededUids.has(it.uid)) {
        deletedUids.push(it.uid);
      } else if (!formFailedUidSet.has(it.uid)) {
        failedItems.push({
          uid: it.uid,
          label: describeResponse(it),
          reason: 'Chưa xóa được phản hồi.',
        });
        failedUids.push(it.uid);
      } else {
        failedUids.push(it.uid);
      }
    });

    const succeededCount = formSucceededUids.size;
    if (succeededCount > 0) {
      deletedByForm[formId] = succeededCount;
    }

    let status: FormDeleteSummary['status'] = 'failed';
    if (succeededCount === 0) {
      status = 'failed';
    } else if (failedItems.length > 0) {
      status = 'partial';
    } else if (hasAppsScript && formDeletedCount === formItems.length) {
      status = 'full_success';
      formNoteParts.unshift('Đã xóa thành công trên cả Google Sheets & Google Forms.');
    } else if (sheetDeletedCount === formItems.length) {
      status = 'sheet_only';
      if (hasAppsScript && formDeletedCount > 0) {
        formNoteParts.unshift(
          `Đã xóa ${sheetDeletedCount} dòng trên Sheets và ${formDeletedCount} mục trên Google Forms.`
        );
      } else {
        formNoteParts.unshift(`Đã xóa ${sheetDeletedCount} dòng trên Google Sheets.`);
      }
    } else {
      status = 'full_success';
    }

    totalSheetDeleted += sheetDeletedCount;
    totalFormDeleted += formDeletedCount;
    totalFailed += failedItems.length;
    completedResponses += formItems.length;

    formSummaries.push({
      formId,
      formTitle,
      linkedSheetId,
      requestedCount: formItems.length,
      sheetDeletedCount,
      formDeletedCount,
      failedCount: failedItems.length,
      status,
      note: formNoteParts.join(' '),
      failedItems,
    });

    onProgress?.({
      currentFormIndex: fIdx + 1,
      totalForms: formEntries.length,
      currentFormTitle: formTitle,
      completedResponses,
      totalResponses: items.length,
    });
  }

  return {
    totalRequested: items.length,
    totalSheetDeleted,
    totalFormDeleted,
    totalFailed,
    deletedUids,
    deletedByForm,
    failedUids,
    appsScriptConfigured: hasAppsScript,
    formSummaries,
    executedAt: new Date().toISOString(),
  };
}
